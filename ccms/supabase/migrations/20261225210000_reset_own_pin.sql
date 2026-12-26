-- A church's only super admin has nobody to reset their finance PIN. They can now
-- reset it themselves with a code sent to their email. Everyone else still asks a
-- super admin.
--
-- Supabase Auth makes and emails the code (supabase.auth.reauthenticate()), and
-- keeps a sha224 of email + code on auth.users. The code is checked here.

ALTER TABLE public.finance_pins
  ADD COLUMN IF NOT EXISTS reset_code_at    timestamptz,
  ADD COLUMN IF NOT EXISTS reset_code_tries integer NOT NULL DEFAULT 0;

COMMENT ON COLUMN public.finance_pins.reset_code_at IS
  'When the code last tried was sent. reset_code_tries counts against that code only.';
COMMENT ON COLUMN public.finance_pins.reset_code_tries IS
  'Wrong tries on that code. 5 means it is finished, and a used code is set to 5.';

ALTER TABLE public.alerts DROP CONSTRAINT IF EXISTS alerts_action_check;
ALTER TABLE public.alerts ADD CONSTRAINT alerts_action_check
  CHECK (action IN ('edited', 'voided', 'corrected', 'pin_locked', 'pin_reset', 'own_pin_reset'));

-- True for a super admin when no other super admin has ever signed in. One who was
-- invited but never joined can't help anybody.
CREATE OR REPLACE FUNCTION public.can_reset_own_pin()
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT COALESCE(get_my_role() = 'super_admin', false) AND NOT EXISTS (
    SELECT 1
    FROM user_roles r
    JOIN auth.users u ON u.id = r.user_id
    WHERE r.org_id = get_my_org_id()
      AND r.role = 'super_admin'
      AND r.is_active
      AND r.user_id <> auth.uid()
      AND u.last_sign_in_at IS NOT NULL
  );
$function$;

CREATE OR REPLACE FUNCTION public.finance_pin_state()
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT jsonb_build_object(
    'has_pin', p.user_id IS NOT NULL,
    'unlocked_seconds', CASE WHEN finance_unlocked() THEN CEIL(EXTRACT(epoch FROM p.unlocked_until - now()))::int ELSE 0 END,
    'locked_seconds', GREATEST(0, COALESCE(CEIL(EXTRACT(epoch FROM p.locked_until - now())), 0))::int,
    'email_reset', can_reset_own_pin()
  )
  FROM (SELECT auth.uid() AS uid) me
  LEFT JOIN finance_pins p ON p.user_id = me.uid;
$function$;

-- No branches given means every branch.
CREATE OR REPLACE FUNCTION public.send_finance_alert(
  p_org_id uuid, p_branch_ids uuid[], p_action text, p_transaction_id uuid DEFAULT NULL,
  p_entry jsonb DEFAULT NULL, p_changes jsonb DEFAULT NULL, p_reason text DEFAULT NULL, p_expense_id uuid DEFAULT NULL
)
RETURNS void
LANGUAGE sql SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  INSERT INTO alerts (org_id, recipient_id, actor_name, actor_role, action, transaction_id, expense_id, entry, changes, reason)
  SELECT p_org_id, r.user_id, (SELECT full_name FROM profiles WHERE id = auth.uid()), get_my_role(),
         p_action, p_transaction_id, p_expense_id, p_entry, p_changes, p_reason
  FROM user_roles r
  WHERE r.org_id = p_org_id
    AND r.is_active
    AND r.user_id IS DISTINCT FROM auth.uid()
    AND (r.role = 'super_admin'
         OR (r.role IN ('admin', 'finance_officer') AND (p_branch_ids IS NULL OR r.branch_id = ANY (p_branch_ids))));
$function$;

-- Same as before, except that a super admin who gets locked out is reported to the
-- finance people in every branch, not only the branch on the super admin's own record.
CREATE OR REPLACE FUNCTION public.verify_finance_pin(p_pin text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_pin   public.finance_pins%ROWTYPE;
  v_tries integer;
BEGIN
  IF public.get_my_role() IS NULL OR public.get_my_role() NOT IN ('super_admin', 'admin', 'finance_officer') THEN
    RAISE EXCEPTION 'You don''t have finance access';
  END IF;

  SELECT * INTO v_pin FROM public.finance_pins WHERE user_id = auth.uid() FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'You don''t have a PIN yet';
  END IF;
  IF v_pin.locked_until > now() THEN
    RETURN public.finance_pin_state() || jsonb_build_object('ok', false, 'tries_left', 0);
  END IF;

  IF v_pin.pin_hash = extensions.crypt(COALESCE(p_pin, ''), v_pin.pin_hash) THEN
    UPDATE public.finance_pins SET
      failed_count = 0, locked_until = NULL,
      unlocked_until = now() + interval '5 minutes',
      unlocked_session = COALESCE(auth.jwt() ->> 'session_id', '')
    WHERE user_id = auth.uid();
    RETURN public.finance_pin_state() || jsonb_build_object('ok', true);
  END IF;

  v_tries := v_pin.failed_count + 1;
  IF v_tries < 5 THEN
    UPDATE public.finance_pins SET failed_count = v_tries WHERE user_id = auth.uid();
  ELSE
    UPDATE public.finance_pins SET
      failed_count = 0, locked_until = now() + interval '15 minutes', unlocked_until = NULL
    WHERE user_id = auth.uid();
    INSERT INTO public.audit_logs (org_id, actor_id, actor_name, actor_role, action, table_name, record_id)
    SELECT org_id, id, full_name, public.get_my_role(), 'pin_locked', 'finance_pins', id
    FROM public.profiles WHERE id = auth.uid();
    PERFORM public.send_finance_alert(
      v_pin.org_id,
      CASE WHEN public.get_my_role() = 'super_admin' THEN NULL ELSE ARRAY[public.get_my_branch_id()] END,
      'pin_locked');
  END IF;
  RETURN public.finance_pin_state() || jsonb_build_object('ok', false, 'tries_left', 5 - v_tries);
END;
$function$;

-- With only a code it checks the code, so the app can move on to the new PIN.
-- With a PIN as well it sets the PIN, and the code can't be used again.
-- This works while the PIN is locked, because the code went to the person's email.
CREATE OR REPLACE FUNCTION public.reset_own_finance_pin(p_code text, p_pin text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_pin   public.finance_pins%ROWTYPE;
  v_email text;
  v_hash  text;
  v_sent  timestamptz;
  v_tries integer;
  v_state jsonb;
BEGIN
  IF NOT public.can_reset_own_pin() THEN
    RAISE EXCEPTION 'Ask a super admin to reset your PIN';
  END IF;
  SELECT * INTO v_pin FROM public.finance_pins WHERE user_id = auth.uid() FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'You don''t have a PIN yet';
  END IF;

  SELECT email, reauthentication_token, reauthentication_sent_at INTO v_email, v_hash, v_sent
  FROM auth.users WHERE id = auth.uid();
  v_tries := CASE WHEN v_pin.reset_code_at = v_sent THEN v_pin.reset_code_tries ELSE 0 END;

  IF COALESCE(v_hash, '') = '' OR v_sent IS NULL OR v_sent < now() - interval '10 minutes' OR v_tries >= 5 THEN
    RETURN public.finance_pin_state() || jsonb_build_object('ok', false, 'code_expired', true);
  END IF;

  IF v_hash <> encode(extensions.digest(v_email || regexp_replace(COALESCE(p_code, ''), '\D', '', 'g'), 'sha224'), 'hex') THEN
    UPDATE public.finance_pins SET reset_code_at = v_sent, reset_code_tries = v_tries + 1 WHERE user_id = auth.uid();
    RETURN public.finance_pin_state() || jsonb_build_object('ok', false, 'tries_left', 4 - v_tries);
  END IF;
  IF p_pin IS NULL THEN
    RETURN public.finance_pin_state() || jsonb_build_object('ok', true);
  END IF;

  -- set_finance_pin checks the new PIN. If it refuses, this delete is undone too.
  DELETE FROM public.finance_pins WHERE user_id = auth.uid();
  v_state := public.set_finance_pin(p_pin);
  UPDATE public.finance_pins SET reset_code_at = v_sent, reset_code_tries = 5 WHERE user_id = auth.uid();

  INSERT INTO public.audit_logs (org_id, actor_id, actor_name, actor_role, action, table_name, record_id)
  SELECT org_id, id, full_name, 'super_admin', 'own_pin_reset', 'finance_pins', id
  FROM public.profiles WHERE id = auth.uid();
  PERFORM public.send_finance_alert(v_pin.org_id, NULL, 'own_pin_reset');
  RETURN v_state;
END;
$function$;

REVOKE EXECUTE ON FUNCTION
  public.can_reset_own_pin(),
  public.reset_own_finance_pin(text, text)
FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reset_own_finance_pin(text, text) TO authenticated;
