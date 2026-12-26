-- A correction now goes into the closed month it corrects, not the month it was
-- made in. Fixing a November entry in December changes November only.
--   * The new entry takes the original's dates. created_at says when it was made.
--   * It is the only thing that can enter a closed month. Adding, editing and
--     voiding there are still refused, and a correction can't be voided: correct
--     the original again instead.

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
  IF TG_OP = 'INSERT' AND NEW.corrects_id IS NOT NULL AND current_setting('ccms.correcting', TRUE) = 'true' THEN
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

CREATE OR REPLACE FUNCTION public.guard_expenses()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_voiding    boolean := COALESCE(current_setting('ccms.voiding', TRUE), '') = 'true';
  v_correcting boolean := COALESCE(current_setting('ccms.correcting', TRUE), '') = 'true';
  -- Links that go blank by themselves when the other record is removed.
  v_links      text[] := ARRAY['category_id', 'recorded_by', 'voided_by'];
  v_same       boolean;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.is_voided THEN
      RAISE EXCEPTION 'A new expense can''t start as voided';
    END IF;
    IF NEW.corrects_id IS NOT NULL AND NOT v_correcting THEN
      RAISE EXCEPTION 'Use Correct to correct an expense';
    END IF;
  ELSE
    -- Nothing changed except a link going blank: always allowed, no figure moves.
    v_same := (to_jsonb(NEW) - v_links - 'updated_at') = (to_jsonb(OLD) - v_links - 'updated_at')
      AND NOT EXISTS (
        SELECT 1 FROM unnest(v_links) AS k
        WHERE to_jsonb(NEW) -> k IS DISTINCT FROM to_jsonb(OLD) -> k AND to_jsonb(NEW) ->> k IS NOT NULL
      );
    IF v_same THEN
      RETURN NEW;
    END IF;
    IF OLD.is_voided THEN
      RAISE EXCEPTION 'A voided expense can''t be changed';
    END IF;
    IF NOT v_voiding AND (NEW.is_voided
       OR NEW.voided_at IS NOT NULL OR NEW.voided_by IS NOT NULL
       OR NEW.voided_by_name IS NOT NULL OR NEW.voided_by_role IS NOT NULL
       OR NEW.void_reason IS NOT NULL) THEN
      RAISE EXCEPTION 'Use Void to cancel an expense';
    END IF;
  END IF;

  -- Work done from the Supabase dashboard, such as loading a new church's old records, skips the lock.
  -- So does a correction, which goes into the closed month it corrects.
  IF auth.uid() IS NOT NULL AND NOT (TG_OP = 'INSERT' AND NEW.corrects_id IS NOT NULL AND v_correcting) THEN
    IF TG_OP = 'UPDATE' THEN
      PERFORM public.assert_month_open(OLD.org_id, OLD.expense_date);
    END IF;
    PERFORM public.assert_month_open(NEW.org_id, NEW.expense_date);
  END IF;
  RETURN NEW;
END;
$function$;

-- The person gives the right amount; the difference goes in the original's month.
-- 0 means the entry should never have been there.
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

  PERFORM set_config('ccms.correcting', 'true', TRUE);
  INSERT INTO public.transactions (
    org_id, branch_id, member_id, household_id, event_id, category_id, amount, payment_method,
    transaction_date, credit_month, notes, recorded_by, is_collective, pledge_id, corrects_id
  ) VALUES (
    v_tx.org_id, v_tx.branch_id, v_tx.member_id, v_tx.household_id, v_tx.event_id, v_tx.category_id,
    v_right - v_now, v_tx.payment_method,
    v_tx.transaction_date, v_tx.credit_month, v_reason, auth.uid(), v_tx.is_collective, v_tx.pledge_id, v_tx.id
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

CREATE OR REPLACE FUNCTION public.correct_expense(p_expense_id uuid, p_right_amount numeric, p_reason text)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_expense public.expenses%ROWTYPE := public.expense_to_change(p_expense_id);
  v_reason  text := left(btrim(COALESCE(p_reason, '')), 300);
  v_right   numeric := round(p_right_amount, 2);
  v_now     numeric;
  v_today   date := public.church_today(v_expense.org_id);
  v_id      uuid;
  v_entry   jsonb;
  v_change  jsonb;
BEGIN
  IF v_expense.corrects_id IS NOT NULL THEN
    RAISE EXCEPTION 'Correct the original expense instead';
  END IF;
  IF v_today <= public.month_closes_on(v_expense.expense_date) THEN
    RAISE EXCEPTION '% is still open, so edit or void the expense instead', to_char(v_expense.expense_date, 'FMMonth YYYY');
  END IF;
  IF v_right IS NULL OR v_right < 0 THEN
    RAISE EXCEPTION 'Enter the right amount, or 0 if it should never have been recorded';
  END IF;

  SELECT v_expense.amount + COALESCE(SUM(amount), 0) INTO v_now
  FROM public.expenses WHERE corrects_id = v_expense.id AND NOT is_voided;
  IF v_right = v_now THEN
    RAISE EXCEPTION 'That is already the amount';
  END IF;
  PERFORM public.assert_reason_and_pin(v_reason);

  PERFORM set_config('ccms.correcting', 'true', TRUE);
  INSERT INTO public.expenses (org_id, branch_id, category_id, amount, payment_method, expense_date, notes, recorded_by, corrects_id)
  VALUES (v_expense.org_id, v_expense.branch_id, v_expense.category_id, v_right - v_now, v_expense.payment_method, v_expense.expense_date, v_reason, auth.uid(), v_expense.id)
  RETURNING id INTO v_id;
  PERFORM set_config('ccms.correcting', 'false', TRUE);

  v_entry  := public.expense_entry(v_expense);
  v_change := jsonb_build_array(jsonb_build_object('field', 'amount', 'from', v_now::text, 'to', v_right::text));
  INSERT INTO public.audit_logs (org_id, actor_id, actor_name, actor_role, action, table_name, record_id, reason, entry, changes)
  SELECT v_expense.org_id, id, full_name, public.get_my_role(), 'corrected', 'expenses', v_expense.id, v_reason, v_entry, v_change
  FROM public.profiles WHERE id = auth.uid();
  PERFORM public.send_finance_alert(v_expense.org_id, ARRAY[v_expense.branch_id], 'corrected', NULL, v_entry, v_change, v_reason, v_expense.id);
  RETURN v_id;
END;
$function$;
