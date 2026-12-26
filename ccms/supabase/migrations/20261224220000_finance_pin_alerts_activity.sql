-- Finance PIN, alerts and the activity log.
--   * Editing or voiding a gift needs the person's 4 digit PIN. The right PIN
--     opens 5 minutes, only on the device it was typed on.
--   * 5 wrong tries locks the PIN for 15 minutes.
--   * Everyone else with finance access is told about each edit and void.

-- ─── PIN ────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.finance_pins (
  user_id          uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  org_id           uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  pin_hash         text NOT NULL,
  failed_count     integer NOT NULL DEFAULT 0,
  locked_until     timestamptz,
  unlocked_until   timestamptz,
  unlocked_session text,
  updated_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_finance_pins_org_id ON public.finance_pins USING btree (org_id);
-- No policies on purpose: the app can never read or write this table directly.
ALTER TABLE public.finance_pins ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.finance_pins FROM public, anon, authenticated;

-- ─── Alerts ─────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.alerts (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id         uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  recipient_id   uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  actor_name     text,
  actor_role     text,
  action         text NOT NULL CHECK (action IN ('edited', 'voided', 'pin_locked', 'pin_reset')),
  transaction_id uuid REFERENCES public.transactions(id) ON DELETE CASCADE,
  entry          jsonb,
  changes        jsonb,
  reason         text,
  read_at        timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_alerts_recipient ON public.alerts USING btree (recipient_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_alerts_org_id ON public.alerts USING btree (org_id);
CREATE INDEX IF NOT EXISTS idx_alerts_transaction_id ON public.alerts USING btree (transaction_id);
ALTER TABLE public.alerts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.alerts FROM public, anon, authenticated;
GRANT SELECT ON public.alerts TO authenticated;
DROP POLICY IF EXISTS alerts_select ON public.alerts;
CREATE POLICY alerts_select ON public.alerts FOR SELECT TO authenticated
  USING (recipient_id = (SELECT auth.uid()));

-- ─── Activity log ───────────────────────────────────────────────────────────

ALTER TABLE public.audit_logs
  ADD COLUMN IF NOT EXISTS reason  text,
  ADD COLUMN IF NOT EXISTS entry   jsonb,
  ADD COLUMN IF NOT EXISTS changes jsonb;
CREATE INDEX IF NOT EXISTS idx_audit_logs_record_id ON public.audit_logs USING btree (record_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_org_created ON public.audit_logs USING btree (org_id, created_at DESC);

-- A super admin already sees everything. Branch admins and finance officers
-- see changes to the gifts they can see.
DROP POLICY IF EXISTS audit_logs_select_branch ON public.audit_logs;
CREATE POLICY audit_logs_select_branch ON public.audit_logs FOR SELECT TO authenticated
  USING (
    get_my_role() IN ('admin', 'finance_officer')
    AND org_id = get_my_org_id()
    AND table_name = 'transactions'
    AND record_id IN (SELECT id FROM public.transactions)
  );

-- Gifts and pledge payments now change only through update_transaction and
-- void_transaction, so the PIN, reason and log can't be skipped.
DROP POLICY IF EXISTS transactions_update ON public.transactions;
DROP POLICY IF EXISTS pledge_payments_update ON public.pledge_payments;
DROP POLICY IF EXISTS pledge_payments_delete ON public.pledge_payments;

-- ─── Helpers (not callable from the app) ────────────────────────────────────

-- The member, category and amount, as they read at that moment.
CREATE OR REPLACE FUNCTION public.transaction_entry(p_tx public.transactions)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT jsonb_build_object(
    'member', CASE
      WHEN p_tx.is_collective THEN 'Collective offering'
      ELSE COALESCE((SELECT first_name || ' ' || last_name FROM members WHERE id = p_tx.member_id), 'Anonymous')
    END,
    'category', (SELECT name FROM transaction_categories WHERE id = p_tx.category_id),
    'amount', p_tx.amount
  );
$function$;

-- What changed, with names instead of ids: [{field, from, to}]
CREATE OR REPLACE FUNCTION public.transaction_changes(p_old public.transactions, p_new public.transactions)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT jsonb_agg(jsonb_build_object('field', f.field, 'from', f.was, 'to', f.now_is) ORDER BY f.n)
  FROM (VALUES
    (1, 'amount', p_old.amount::text, p_new.amount::text),
    (2, 'member',
      CASE WHEN p_old.member_id IS DISTINCT FROM p_new.member_id THEN COALESCE((SELECT first_name || ' ' || last_name FROM members WHERE id = p_old.member_id), 'Anonymous') END,
      CASE WHEN p_old.member_id IS DISTINCT FROM p_new.member_id THEN COALESCE((SELECT first_name || ' ' || last_name FROM members WHERE id = p_new.member_id), 'Anonymous') END),
    (3, 'category',
      (SELECT name FROM transaction_categories WHERE id = p_old.category_id),
      (SELECT name FROM transaction_categories WHERE id = p_new.category_id)),
    (4, 'branch',
      (SELECT name FROM branches WHERE id = p_old.branch_id),
      (SELECT name FROM branches WHERE id = p_new.branch_id)),
    (5, 'date_received', p_old.transaction_date::text, p_new.transaction_date::text),
    (6, 'giving_month', p_old.credit_month::text, p_new.credit_month::text),
    (7, 'month_reason', p_old.credit_note, p_new.credit_note),
    (8, 'payment_method', p_old.payment_method, p_new.payment_method),
    (9, 'event',
      (SELECT name FROM events WHERE id = p_old.event_id),
      (SELECT name FROM events WHERE id = p_new.event_id)),
    (10, 'reference', p_old.reference_number, p_new.reference_number),
    (11, 'notes', p_old.notes, p_new.notes)
  ) AS f(n, field, was, now_is)
  WHERE f.was IS DISTINCT FROM f.now_is;
$function$;

-- Tells every super admin, plus the branch admins and finance officers of the
-- branches involved. Never the person who made the change.
CREATE OR REPLACE FUNCTION public.send_finance_alert(
  p_org_id uuid, p_branch_ids uuid[], p_action text,
  p_transaction_id uuid DEFAULT NULL, p_entry jsonb DEFAULT NULL, p_changes jsonb DEFAULT NULL, p_reason text DEFAULT NULL
)
RETURNS void
LANGUAGE sql SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  INSERT INTO alerts (org_id, recipient_id, actor_name, actor_role, action, transaction_id, entry, changes, reason)
  SELECT p_org_id, r.user_id, (SELECT full_name FROM profiles WHERE id = auth.uid()), get_my_role(),
         p_action, p_transaction_id, p_entry, p_changes, p_reason
  FROM user_roles r
  WHERE r.org_id = p_org_id
    AND r.is_active
    AND r.user_id IS DISTINCT FROM auth.uid()
    AND (r.role = 'super_admin'
         OR (r.role IN ('admin', 'finance_officer') AND r.branch_id = ANY (p_branch_ids)));
$function$;

CREATE OR REPLACE FUNCTION public.finance_unlocked()
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM finance_pins
    WHERE user_id = auth.uid()
      AND unlocked_until > now()
      AND unlocked_session = COALESCE(auth.jwt() ->> 'session_id', '')
  );
$function$;

-- Every edit and void is logged, and the others are told.
CREATE OR REPLACE FUNCTION public.log_transaction_change()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_voided  boolean := NEW.is_voided AND NOT OLD.is_voided;
  v_changes jsonb;
  v_entry   jsonb;
  v_reason  text;
BEGIN
  IF OLD.is_voided THEN
    RETURN NULL;
  END IF;

  IF v_voided THEN
    v_reason := NEW.void_reason;
  ELSE
    v_changes := public.transaction_changes(OLD, NEW);
    IF v_changes IS NULL THEN
      RETURN NULL;
    END IF;
    v_reason := NULLIF(current_setting('ccms.change_reason', TRUE), '');
  END IF;
  v_entry := public.transaction_entry(NEW);

  INSERT INTO public.audit_logs (org_id, actor_id, actor_name, actor_role, action, table_name, record_id, old_data, new_data, reason, entry, changes)
  VALUES (
    NEW.org_id,
    (SELECT id FROM public.profiles WHERE id = auth.uid()),
    (SELECT full_name FROM public.profiles WHERE id = auth.uid()),
    public.get_my_role(),
    CASE WHEN v_voided THEN 'voided' ELSE 'edited' END,
    'transactions', NEW.id, to_jsonb(OLD), to_jsonb(NEW), v_reason, v_entry, v_changes
  );

  PERFORM public.send_finance_alert(
    NEW.org_id, ARRAY[OLD.branch_id, NEW.branch_id],
    CASE WHEN v_voided THEN 'voided' ELSE 'edited' END,
    NEW.id, v_entry, v_changes, v_reason
  );
  RETURN NULL;
END;
$function$;

-- ─── What the app calls: PIN ────────────────────────────────────────────────

-- Times are sent as seconds left, so a wrong clock on the device doesn't matter.
CREATE OR REPLACE FUNCTION public.finance_pin_state()
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT jsonb_build_object(
    'has_pin', p.user_id IS NOT NULL,
    'unlocked_seconds', CASE WHEN finance_unlocked() THEN CEIL(EXTRACT(epoch FROM p.unlocked_until - now()))::int ELSE 0 END,
    'locked_seconds', GREATEST(0, COALESCE(CEIL(EXTRACT(epoch FROM p.locked_until - now())), 0))::int
  )
  FROM (SELECT auth.uid() AS uid) me
  LEFT JOIN finance_pins p ON p.user_id = me.uid;
$function$;

-- A wrong PIN is an answer, not an error: an error would undo the try count.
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
    PERFORM public.send_finance_alert(v_pin.org_id, ARRAY[public.get_my_branch_id()], 'pin_locked');
  END IF;
  RETURN public.finance_pin_state() || jsonb_build_object('ok', false, 'tries_left', 5 - v_tries);
END;
$function$;

-- Makes a first PIN, or changes one when the current PIN is right.
CREATE OR REPLACE FUNCTION public.set_finance_pin(p_pin text, p_current text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_check jsonb;
BEGIN
  IF public.get_my_role() IS NULL OR public.get_my_role() NOT IN ('super_admin', 'admin', 'finance_officer') THEN
    RAISE EXCEPTION 'You don''t have finance access';
  END IF;
  IF p_pin IS NULL OR p_pin !~ '^[0-9]{4}$' THEN
    RAISE EXCEPTION 'The PIN must be 4 digits';
  END IF;
  IF p_pin ~ '^(.)\1{3}$' OR p_pin IN ('1234', '4321', '0123') THEN
    RAISE EXCEPTION 'That PIN is too easy to guess';
  END IF;

  IF EXISTS (SELECT 1 FROM public.finance_pins WHERE user_id = auth.uid()) THEN
    v_check := public.verify_finance_pin(p_current);
    IF NOT (v_check ->> 'ok')::boolean THEN
      RETURN v_check;
    END IF;
    UPDATE public.finance_pins SET pin_hash = extensions.crypt(p_pin, extensions.gen_salt('bf', 8)), updated_at = now()
    WHERE user_id = auth.uid();
  ELSE
    INSERT INTO public.finance_pins (user_id, org_id, pin_hash, unlocked_until, unlocked_session)
    VALUES (auth.uid(), public.get_my_org_id(), extensions.crypt(p_pin, extensions.gen_salt('bf', 8)),
            now() + interval '5 minutes', COALESCE(auth.jwt() ->> 'session_id', ''));
  END IF;
  RETURN public.finance_pin_state() || jsonb_build_object('ok', true);
END;
$function$;

CREATE OR REPLACE FUNCTION public.lock_finance()
RETURNS void
LANGUAGE sql SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  UPDATE finance_pins SET unlocked_until = NULL WHERE user_id = auth.uid();
$function$;

-- For a forgotten PIN. The person makes a new one the next time they need it.
CREATE OR REPLACE FUNCTION public.reset_finance_pin(p_user_id uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_org uuid := public.get_my_org_id();
BEGIN
  IF public.get_my_role() IS DISTINCT FROM 'super_admin' THEN
    RAISE EXCEPTION 'Only a super admin can reset a PIN';
  END IF;
  IF p_user_id = auth.uid() THEN
    RAISE EXCEPTION 'You can''t reset your own PIN';
  END IF;

  DELETE FROM public.finance_pins WHERE user_id = p_user_id AND org_id = v_org;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'This person has no PIN yet';
  END IF;

  INSERT INTO public.audit_logs (org_id, actor_id, actor_name, actor_role, action, table_name, record_id, entry)
  SELECT v_org, auth.uid(), (SELECT full_name FROM public.profiles WHERE id = auth.uid()), 'super_admin',
         'pin_reset', 'finance_pins', p_user_id, jsonb_build_object('member', full_name)
  FROM public.profiles WHERE id = p_user_id;
  INSERT INTO public.alerts (org_id, recipient_id, actor_name, actor_role, action)
  SELECT v_org, p_user_id, full_name, 'super_admin', 'pin_reset' FROM public.profiles WHERE id = auth.uid();
END;
$function$;

-- One alert, or all of them when no id is given.
CREATE OR REPLACE FUNCTION public.mark_alerts_read(p_alert_id uuid DEFAULT NULL)
RETURNS void
LANGUAGE sql SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  UPDATE alerts SET read_at = now()
  WHERE recipient_id = auth.uid() AND read_at IS NULL AND (p_alert_id IS NULL OR id = p_alert_id);
$function$;

-- ─── What the app calls: edit and void ──────────────────────────────────────

CREATE OR REPLACE FUNCTION public.update_transaction(p_transaction_id uuid, p_changes jsonb, p_reason text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_fields constant text[] := ARRAY['branch_id', 'member_id', 'category_id', 'event_id', 'amount', 'payment_method',
                                    'transaction_date', 'reference_number', 'notes', 'credit_month', 'credit_note'];
  v_tx     public.transactions%ROWTYPE;
  v_new    public.transactions%ROWTYPE;
  v_role   text := public.get_my_role();
  v_reason text := left(btrim(COALESCE(p_reason, '')), 300);
BEGIN
  SELECT * INTO v_tx FROM public.transactions
  WHERE id = p_transaction_id AND org_id = public.get_my_org_id()
  FOR UPDATE;

  IF NOT FOUND
     OR v_role IS NULL
     OR NOT (v_role = 'super_admin'
             OR (v_role IN ('admin', 'finance_officer') AND v_tx.branch_id = public.get_my_branch_id())) THEN
    RAISE EXCEPTION 'You can''t edit this entry';
  END IF;
  IF v_tx.is_voided THEN
    RAISE EXCEPTION 'A voided entry can''t be edited';
  END IF;

  -- Only the fields on the form, whatever else is sent.
  v_new := jsonb_populate_record(v_tx, (
    SELECT COALESCE(jsonb_object_agg(key, value), '{}'::jsonb) FROM jsonb_each(p_changes) WHERE key = ANY (v_fields)
  ));
  IF v_tx.pledge_payment_id IS NOT NULL THEN
    v_new.notes := COALESCE(v_new.notes, 'Pledge payment');
  END IF;
  v_new.credit_month := date_trunc('month', v_new.credit_month)::date;

  IF v_role <> 'super_admin' AND v_new.branch_id IS DISTINCT FROM v_tx.branch_id THEN
    RAISE EXCEPTION 'You can''t move this entry to another branch';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.branches WHERE id = v_new.branch_id AND org_id = v_tx.org_id)
     OR (v_new.member_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.members WHERE id = v_new.member_id AND org_id = v_tx.org_id))
     OR (v_new.category_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.transaction_categories WHERE id = v_new.category_id AND org_id = v_tx.org_id))
     OR (v_new.event_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.events WHERE id = v_new.event_id AND org_id = v_tx.org_id)) THEN
    RAISE EXCEPTION 'Something on this entry doesn''t belong to your church';
  END IF;

  IF to_jsonb(v_new) = to_jsonb(v_tx) THEN
    RAISE EXCEPTION 'Nothing was changed';
  END IF;
  IF v_reason = '' THEN
    RAISE EXCEPTION 'Please give a reason';
  END IF;
  IF NOT public.finance_unlocked() THEN
    RAISE EXCEPTION 'Enter your finance PIN' USING ERRCODE = 'CCPIN';
  END IF;

  PERFORM set_config('ccms.change_reason', v_reason, TRUE);
  UPDATE public.transactions SET
    branch_id        = v_new.branch_id,
    member_id        = v_new.member_id,
    category_id      = v_new.category_id,
    event_id         = v_new.event_id,
    amount           = v_new.amount,
    payment_method   = v_new.payment_method,
    transaction_date = v_new.transaction_date,
    reference_number = v_new.reference_number,
    notes            = v_new.notes,
    credit_month     = v_new.credit_month,
    credit_note      = v_new.credit_note,
    updated_at       = now()
  WHERE id = v_tx.id;

  -- Keep the pledge in step. Before, editing its gift left the pledge behind.
  IF v_tx.pledge_payment_id IS NOT NULL THEN
    UPDATE public.pledge_payments SET
      amount           = v_new.amount,
      payment_date     = v_new.transaction_date,
      payment_method   = v_new.payment_method,
      reference_number = v_new.reference_number,
      notes            = v_new.notes
    WHERE id = v_tx.pledge_payment_id;
  END IF;
  PERFORM set_config('ccms.change_reason', '', TRUE);
END;
$function$;

CREATE OR REPLACE FUNCTION public.void_transaction(p_transaction_id uuid, p_reason text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_tx     public.transactions%ROWTYPE;
  v_role   text := public.get_my_role();
  v_reason text := left(btrim(COALESCE(p_reason, '')), 300);
BEGIN
  SELECT * INTO v_tx FROM public.transactions
  WHERE id = p_transaction_id AND org_id = public.get_my_org_id()
  FOR UPDATE;

  IF NOT FOUND
     OR v_role IS NULL
     OR NOT (v_role = 'super_admin'
             OR (v_role IN ('admin', 'finance_officer') AND v_tx.branch_id = public.get_my_branch_id())) THEN
    RAISE EXCEPTION 'You can''t void this entry';
  END IF;
  IF v_tx.is_voided THEN
    RAISE EXCEPTION 'This entry is already voided';
  END IF;
  IF v_reason = '' THEN
    RAISE EXCEPTION 'Please give a reason';
  END IF;
  IF NOT public.finance_unlocked() THEN
    RAISE EXCEPTION 'Enter your finance PIN' USING ERRCODE = 'CCPIN';
  END IF;

  PERFORM public.mark_transaction_voided(v_tx.id, v_reason);

  -- If it was a pledge payment, take it off the pledge as well.
  IF v_tx.pledge_payment_id IS NOT NULL THEN
    DELETE FROM public.pledge_payments WHERE id = v_tx.pledge_payment_id;
  END IF;
END;
$function$;

-- ─── Who may call what ──────────────────────────────────────────────────────

REVOKE ALL ON FUNCTION
  public.transaction_entry(public.transactions),
  public.transaction_changes(public.transactions, public.transactions),
  public.send_finance_alert(uuid, uuid[], text, uuid, jsonb, jsonb, text),
  public.finance_unlocked(),
  public.finance_pin_state(),
  public.verify_finance_pin(text),
  public.set_finance_pin(text, text),
  public.lock_finance(),
  public.reset_finance_pin(uuid),
  public.mark_alerts_read(uuid),
  public.update_transaction(uuid, jsonb, text)
FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION
  public.finance_pin_state(),
  public.verify_finance_pin(text),
  public.set_finance_pin(text, text),
  public.lock_finance(),
  public.reset_finance_pin(uuid),
  public.mark_alerts_read(uuid),
  public.update_transaction(uuid, jsonb, text)
TO authenticated;

-- Voids logged before this change get their reason and entry filled in.
UPDATE public.audit_logs l SET
  reason = COALESCE(l.reason, t.void_reason),
  entry  = COALESCE(l.entry, public.transaction_entry(t))
FROM public.transactions t
WHERE l.table_name = 'transactions' AND l.record_id = t.id AND l.action = 'voided';
