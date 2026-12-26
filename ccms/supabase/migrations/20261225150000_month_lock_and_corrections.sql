-- Month lock and corrections.
--   * A month closes 7 days after it ends: November stays open through
--     7 December. After that nothing received in it can be added, edited or
--     voided, so its figures never change again.
--   * A mistake found later is fixed with a correction: a new entry dated
--     today for the difference, linked to the original. It can be negative.

ALTER TABLE public.transactions
  ADD COLUMN IF NOT EXISTS corrects_id uuid REFERENCES public.transactions(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS idx_transactions_corrects_id ON public.transactions USING btree (corrects_id);

-- Only a correction can be negative, and it can never be zero.
ALTER TABLE public.transactions DROP CONSTRAINT IF EXISTS transactions_amount_check;
ALTER TABLE public.transactions ADD CONSTRAINT transactions_amount_check
  CHECK (amount > 0 OR (corrects_id IS NOT NULL AND amount <> 0));

ALTER TABLE public.alerts DROP CONSTRAINT IF EXISTS alerts_action_check;
ALTER TABLE public.alerts ADD CONSTRAINT alerts_action_check
  CHECK (action IN ('edited', 'voided', 'corrected', 'pin_locked', 'pin_reset'));

-- ─── The lock ───────────────────────────────────────────────────────────────

-- The last day a month can still change.
CREATE OR REPLACE FUNCTION public.month_closes_on(p_date date)
RETURNS date
LANGUAGE sql IMMUTABLE
SET search_path TO 'public'
AS $function$
  SELECT (date_trunc('month', p_date::timestamp) + interval '1 month 6 days')::date;
$function$;

-- Today, where the church is.
CREATE OR REPLACE FUNCTION public.church_today(p_org_id uuid)
RETURNS date
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT (now() AT TIME ZONE COALESCE((SELECT timezone FROM organisations WHERE id = p_org_id), 'Africa/Accra'))::date;
$function$;

CREATE OR REPLACE FUNCTION public.assert_month_open(p_org_id uuid, p_date date)
RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF public.church_today(p_org_id) > public.month_closes_on(p_date) THEN
    RAISE EXCEPTION '% closed on %, so it can''t be changed',
      to_char(p_date, 'FMMonth YYYY'), to_char(public.month_closes_on(p_date), 'FMDD FMMonth YYYY');
  END IF;
END;
$function$;

-- The last line of defence, whatever route a change takes. Links that go blank
-- when another record is deleted are let through: no figure moves.
CREATE OR REPLACE FUNCTION public.lock_closed_months()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  -- Work done from the Supabase dashboard, such as loading a new church's old records.
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NEW.amount = OLD.amount
       AND NEW.is_voided = OLD.is_voided
       AND NEW.branch_id = OLD.branch_id
       AND NEW.transaction_date IS NOT DISTINCT FROM OLD.transaction_date
       AND NEW.credit_month = OLD.credit_month
       AND (NEW.category_id IS NOT DISTINCT FROM OLD.category_id OR NEW.category_id IS NULL)
       AND (NEW.member_id IS NOT DISTINCT FROM OLD.member_id OR NEW.member_id IS NULL) THEN
      RETURN NEW;
    END IF;
    PERFORM public.assert_month_open(OLD.org_id, OLD.transaction_date);
  END IF;
  PERFORM public.assert_month_open(NEW.org_id, NEW.transaction_date);
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_lock_closed_months ON public.transactions;
CREATE TRIGGER trg_lock_closed_months
  BEFORE INSERT OR UPDATE ON public.transactions
  FOR EACH ROW EXECUTE FUNCTION public.lock_closed_months();

-- Same as before, and a correction can only come from correct_transaction.
CREATE OR REPLACE FUNCTION public.guard_voided_transactions()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
DECLARE
  -- Links that go blank by themselves when the other record is removed.
  v_links text[] := ARRAY['pledge_id', 'pledge_payment_id', 'member_id', 'household_id',
                          'event_id', 'category_id', 'voided_by'];
  v_new jsonb := to_jsonb(NEW);
  v_old jsonb;
BEGIN
  IF current_setting('ccms.voiding', TRUE) = 'true' THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.is_voided THEN
      RAISE EXCEPTION 'A new entry can''t start as voided';
    END IF;
    IF NEW.corrects_id IS NOT NULL AND current_setting('ccms.correcting', TRUE) IS DISTINCT FROM 'true' THEN
      RAISE EXCEPTION 'Use Correct to correct an entry';
    END IF;
    RETURN NEW;
  END IF;

  v_old := to_jsonb(OLD);

  IF OLD.is_voided THEN
    IF (v_new - v_links) IS DISTINCT FROM (v_old - v_links)
       OR EXISTS (
         SELECT 1 FROM unnest(v_links) AS k
         WHERE v_new -> k IS DISTINCT FROM v_old -> k AND v_new ->> k IS NOT NULL
       ) THEN
      RAISE EXCEPTION 'A voided entry can''t be changed';
    END IF;
  ELSIF NEW.is_voided
     OR NEW.voided_at IS NOT NULL OR NEW.voided_by IS NOT NULL
     OR NEW.voided_by_name IS NOT NULL OR NEW.voided_by_role IS NOT NULL
     OR NEW.void_reason IS NOT NULL THEN
    RAISE EXCEPTION 'Use Void to cancel an entry';
  END IF;
  RETURN NEW;
END;
$function$;

-- ─── Corrections ────────────────────────────────────────────────────────────

-- The person gives the right amount; the difference is recorded today.
-- 0 means the gift should never have been there.
CREATE OR REPLACE FUNCTION public.correct_transaction(p_transaction_id uuid, p_right_amount numeric, p_reason text)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_tx     public.transactions%ROWTYPE;
  v_role   text := public.get_my_role();
  v_reason text := left(btrim(COALESCE(p_reason, '')), 300);
  v_right  numeric(12,2) := round(p_right_amount, 2);
  v_now    numeric(12,2);
  v_today  date;
  v_month  date;
  v_id     uuid;
  v_entry  jsonb;
  v_change jsonb;
BEGIN
  SELECT * INTO v_tx FROM public.transactions
  WHERE id = p_transaction_id AND org_id = public.get_my_org_id()
  FOR UPDATE;

  IF NOT FOUND
     OR v_role IS NULL
     OR NOT (v_role = 'super_admin'
             OR (v_role IN ('admin', 'finance_officer') AND v_tx.branch_id = public.get_my_branch_id())) THEN
    RAISE EXCEPTION 'You can''t correct this entry';
  END IF;
  IF v_tx.is_voided THEN
    RAISE EXCEPTION 'A voided entry can''t be corrected';
  END IF;
  IF v_tx.corrects_id IS NOT NULL THEN
    RAISE EXCEPTION 'Correct the original entry instead';
  END IF;

  v_today := public.church_today(v_tx.org_id);
  IF v_today <= public.month_closes_on(v_tx.transaction_date) THEN
    RAISE EXCEPTION '% is still open, so edit or void the entry instead', to_char(v_tx.transaction_date, 'FMMonth YYYY');
  END IF;
  IF v_right IS NULL OR v_right < 0 THEN
    RAISE EXCEPTION 'Enter the right amount, or 0 if it should never have been recorded';
  END IF;

  SELECT v_tx.amount + COALESCE(SUM(amount), 0) INTO v_now
  FROM public.transactions WHERE corrects_id = v_tx.id AND NOT is_voided;
  IF v_right = v_now THEN
    RAISE EXCEPTION 'That is already the amount';
  END IF;
  IF v_reason = '' THEN
    RAISE EXCEPTION 'Please give a reason';
  END IF;
  IF NOT public.finance_unlocked() THEN
    RAISE EXCEPTION 'Enter your finance PIN' USING ERRCODE = 'CCPIN';
  END IF;

  -- Counts for this month, or for the gift's own month if that is still ahead.
  v_month := GREATEST(v_tx.credit_month, date_trunc('month', v_today)::date);

  PERFORM set_config('ccms.correcting', 'true', TRUE);
  INSERT INTO public.transactions (
    org_id, branch_id, member_id, household_id, event_id, category_id, amount, payment_method,
    transaction_date, credit_month, notes, recorded_by, is_collective, pledge_id, corrects_id
  ) VALUES (
    v_tx.org_id, v_tx.branch_id, v_tx.member_id, v_tx.household_id, v_tx.event_id, v_tx.category_id,
    v_right - v_now, v_tx.payment_method,
    v_today, v_month, v_reason, auth.uid(), v_tx.is_collective, v_tx.pledge_id, v_tx.id
  ) RETURNING id INTO v_id;
  PERFORM set_config('ccms.correcting', 'false', TRUE);

  v_entry  := public.transaction_entry(v_tx);
  v_change := jsonb_build_array(jsonb_build_object('field', 'amount', 'from', v_now::text, 'to', v_right::text));
  INSERT INTO public.audit_logs (org_id, actor_id, actor_name, actor_role, action, table_name, record_id, reason, entry, changes)
  SELECT v_tx.org_id, id, full_name, v_role, 'corrected', 'transactions', v_tx.id, v_reason, v_entry, v_change
  FROM public.profiles WHERE id = auth.uid();
  PERFORM public.send_finance_alert(v_tx.org_id, ARRAY[v_tx.branch_id], 'corrected', v_tx.id, v_entry, v_change, v_reason);
  RETURN v_id;
END;
$function$;

-- A pledge counts its payments plus any corrections made to them later.
CREATE OR REPLACE FUNCTION public.recalc_pledge_amount_paid(p_pledge_id uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_total numeric(14,2);
BEGIN
  SELECT GREATEST(0,
    COALESCE((SELECT SUM(amount) FROM public.pledge_payments WHERE pledge_id = p_pledge_id), 0)
    + COALESCE((SELECT SUM(amount) FROM public.transactions
                WHERE pledge_id = p_pledge_id AND corrects_id IS NOT NULL AND NOT is_voided), 0)
  ) INTO v_total;

  UPDATE public.pledges SET
    amount_paid = v_total,
    status = CASE
      WHEN status = 'cancelled'     THEN 'cancelled'
      WHEN v_total >= total_amount  THEN 'fulfilled'
      ELSE 'active'
    END
  WHERE id = p_pledge_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.on_correction_change()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM public.recalc_pledge_amount_paid(NEW.pledge_id);
  RETURN NULL;
END;
$function$;

DROP TRIGGER IF EXISTS trg_correction_change ON public.transactions;
CREATE TRIGGER trg_correction_change
  AFTER INSERT OR UPDATE ON public.transactions
  FOR EACH ROW WHEN (NEW.corrects_id IS NOT NULL AND NEW.pledge_id IS NOT NULL)
  EXECUTE FUNCTION public.on_correction_change();

-- ─── Edit and void now check the lock ───────────────────────────────────────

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
    'category', (SELECT name FROM transaction_categories WHERE id = p_tx.category_id)
      || CASE WHEN p_tx.corrects_id IS NOT NULL THEN ' correction' ELSE '' END,
    'amount', p_tx.amount
  );
$function$;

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
  IF v_tx.corrects_id IS NOT NULL THEN
    RAISE EXCEPTION 'A correction can''t be edited. Void it and make a new one';
  END IF;
  PERFORM public.assert_month_open(v_tx.org_id, v_tx.transaction_date);

  -- Only the fields on the form, whatever else is sent.
  v_new := jsonb_populate_record(v_tx, (
    SELECT COALESCE(jsonb_object_agg(key, value), '{}'::jsonb) FROM jsonb_each(p_changes) WHERE key = ANY (v_fields)
  ));
  IF v_tx.pledge_payment_id IS NOT NULL THEN
    v_new.notes := COALESCE(v_new.notes, 'Pledge payment');
  END IF;
  v_new.credit_month := date_trunc('month', v_new.credit_month)::date;

  PERFORM public.assert_month_open(v_tx.org_id, v_new.transaction_date);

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
  PERFORM public.assert_month_open(v_tx.org_id, v_tx.transaction_date);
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

-- A correction is not another gift.
CREATE OR REPLACE FUNCTION public.get_top_givers(p_org_id uuid, p_branch_id uuid DEFAULT NULL::uuid, p_start date DEFAULT NULL::date, p_end date DEFAULT NULL::date, p_limit integer DEFAULT 25)
RETURNS TABLE(member_id uuid, first_name text, last_name text, member_number text, branch_name text, total_given numeric, gift_count bigint, last_gift_date date)
LANGUAGE sql STABLE
AS $function$
  SELECT m.id, m.first_name, m.last_name, m.member_number,
    br.name, SUM(t.amount), COUNT(t.id) FILTER (WHERE t.corrects_id IS NULL), MAX(t.transaction_date)
  FROM transactions t
  JOIN members m ON m.id = t.member_id
  LEFT JOIN branches br ON br.id = m.branch_id
  WHERE t.org_id = p_org_id AND NOT t.is_voided AND p_org_id = get_my_org_id() AND t.member_id IS NOT NULL AND t.is_collective IS NOT TRUE
    AND (p_branch_id IS NULL OR t.branch_id = p_branch_id)
    AND (p_start IS NULL OR t.credit_month >= date_trunc('month', p_start)::date)
    AND (p_end IS NULL OR t.credit_month <= p_end)
  GROUP BY m.id, m.first_name, m.last_name, m.member_number, br.name
  ORDER BY SUM(t.amount) DESC LIMIT p_limit;
$function$;

REVOKE ALL ON FUNCTION
  public.church_today(uuid),
  public.assert_month_open(uuid, date),
  public.lock_closed_months(),
  public.on_correction_change(),
  public.correct_transaction(uuid, numeric, text)
FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.correct_transaction(uuid, numeric, text) TO authenticated;
