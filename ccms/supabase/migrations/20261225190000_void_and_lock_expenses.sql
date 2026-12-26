-- Expenses get the same protection as giving.
--   * Void replaces delete. A voided expense stays on record and stops counting.
--   * Editing, voiding and correcting need the finance PIN and a reason, go in
--     the activity log, and alert everyone else with finance access.
--   * The month lock covers expenses too, by the date of the expense.

ALTER TABLE public.expenses
  ADD COLUMN IF NOT EXISTS is_voided      boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS voided_at      timestamptz,
  ADD COLUMN IF NOT EXISTS voided_by      uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS voided_by_name text,
  ADD COLUMN IF NOT EXISTS voided_by_role text,
  ADD COLUMN IF NOT EXISTS void_reason    text,
  ADD COLUMN IF NOT EXISTS corrects_id    uuid REFERENCES public.expenses(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS idx_expenses_voided_by ON public.expenses USING btree (voided_by);
CREATE INDEX IF NOT EXISTS idx_expenses_corrects_id ON public.expenses USING btree (corrects_id);

-- Only a correction can be negative, and it can never be zero.
ALTER TABLE public.expenses DROP CONSTRAINT IF EXISTS expenses_amount_check;
ALTER TABLE public.expenses ADD CONSTRAINT expenses_amount_check
  CHECK (amount > 0 OR (corrects_id IS NOT NULL AND amount <> 0));

-- Expenses change only through the functions below.
DROP POLICY IF EXISTS expenses_update ON public.expenses;
DROP POLICY IF EXISTS expenses_delete ON public.expenses;

-- ─── Alerts and the activity log ────────────────────────────────────────────

ALTER TABLE public.alerts
  ADD COLUMN IF NOT EXISTS expense_id uuid REFERENCES public.expenses(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS idx_alerts_expense_id ON public.alerts USING btree (expense_id);

-- Branch admins and finance officers also see changes to their branch's expenses.
DROP POLICY IF EXISTS audit_logs_select_branch ON public.audit_logs;
CREATE POLICY audit_logs_select_branch ON public.audit_logs FOR SELECT TO authenticated
USING (
  get_my_role() = ANY (ARRAY['admin'::text, 'finance_officer'::text])
  AND org_id = get_my_org_id()
  AND ((table_name = 'transactions' AND record_id IN (SELECT id FROM public.transactions))
       OR (table_name = 'expenses' AND record_id IN (SELECT id FROM public.expenses)))
);

DROP FUNCTION IF EXISTS public.send_finance_alert(uuid, uuid[], text, uuid, jsonb, jsonb, text);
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
         OR (r.role IN ('admin', 'finance_officer') AND r.branch_id = ANY (p_branch_ids)));
$function$;

CREATE OR REPLACE FUNCTION public.expense_entry(p_expense public.expenses)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT jsonb_build_object(
    'kind', CASE WHEN p_expense.corrects_id IS NOT NULL THEN 'Expense correction' ELSE 'Expense' END,
    'category', COALESCE((SELECT name FROM transaction_categories WHERE id = p_expense.category_id), 'Uncategorised'),
    'amount', p_expense.amount
  );
$function$;

CREATE OR REPLACE FUNCTION public.expense_changes(p_old public.expenses, p_new public.expenses)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT jsonb_agg(jsonb_build_object('field', f.field, 'from', f.was, 'to', f.now_is) ORDER BY f.n)
  FROM (VALUES
    (1, 'amount', p_old.amount::text, p_new.amount::text),
    (2, 'category',
      (SELECT name FROM transaction_categories WHERE id = p_old.category_id),
      (SELECT name FROM transaction_categories WHERE id = p_new.category_id)),
    (3, 'branch',
      (SELECT name FROM branches WHERE id = p_old.branch_id),
      (SELECT name FROM branches WHERE id = p_new.branch_id)),
    (4, 'expense_date', p_old.expense_date::text, p_new.expense_date::text),
    (5, 'payment_method', p_old.payment_method, p_new.payment_method),
    (6, 'notes', p_old.notes, p_new.notes)
  ) AS f(n, field, was, now_is)
  WHERE f.was IS DISTINCT FROM f.now_is;
$function$;

CREATE OR REPLACE FUNCTION public.log_expense_change()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_voided  boolean := NEW.is_voided AND NOT OLD.is_voided;
  v_action  text := CASE WHEN v_voided THEN 'voided' ELSE 'edited' END;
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
    v_changes := public.expense_changes(OLD, NEW);
    IF v_changes IS NULL THEN
      RETURN NULL;
    END IF;
    v_reason := NULLIF(current_setting('ccms.change_reason', TRUE), '');
  END IF;
  v_entry := public.expense_entry(NEW);

  INSERT INTO public.audit_logs (org_id, actor_id, actor_name, actor_role, action, table_name, record_id, old_data, new_data, reason, entry, changes)
  VALUES (
    NEW.org_id,
    (SELECT id FROM public.profiles WHERE id = auth.uid()),
    (SELECT full_name FROM public.profiles WHERE id = auth.uid()),
    public.get_my_role(), v_action, 'expenses', NEW.id, to_jsonb(OLD), to_jsonb(NEW), v_reason, v_entry, v_changes
  );
  PERFORM public.send_finance_alert(NEW.org_id, ARRAY[OLD.branch_id, NEW.branch_id], v_action, NULL, v_entry, v_changes, v_reason, NEW.id);
  RETURN NULL;
END;
$function$;

DROP TRIGGER IF EXISTS trg_log_expense_change ON public.expenses;
CREATE TRIGGER trg_log_expense_change
  AFTER UPDATE ON public.expenses
  FOR EACH ROW EXECUTE FUNCTION public.log_expense_change();

-- ─── The last line of defence, whatever route a change takes ────────────────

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
  IF auth.uid() IS NOT NULL THEN
    IF TG_OP = 'UPDATE' THEN
      PERFORM public.assert_month_open(OLD.org_id, OLD.expense_date);
    END IF;
    PERFORM public.assert_month_open(NEW.org_id, NEW.expense_date);
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_guard_expenses ON public.expenses;
CREATE TRIGGER trg_guard_expenses
  BEFORE INSERT OR UPDATE ON public.expenses
  FOR EACH ROW EXECUTE FUNCTION public.guard_expenses();

-- ─── Edit, void and correct ─────────────────────────────────────────────────

-- The expense, if this person may change it. Locks the row until they are done.
CREATE OR REPLACE FUNCTION public.expense_to_change(p_expense_id uuid)
RETURNS public.expenses
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_expense public.expenses%ROWTYPE;
  v_role    text := public.get_my_role();
BEGIN
  SELECT * INTO v_expense FROM public.expenses
  WHERE id = p_expense_id AND org_id = public.get_my_org_id()
  FOR UPDATE;

  IF NOT FOUND
     OR v_role IS NULL
     OR NOT (v_role = 'super_admin'
             OR (v_role IN ('admin', 'finance_officer') AND v_expense.branch_id = public.get_my_branch_id())) THEN
    RAISE EXCEPTION 'You can''t change this expense';
  END IF;
  IF v_expense.is_voided THEN
    RAISE EXCEPTION 'This expense is already voided';
  END IF;
  RETURN v_expense;
END;
$function$;

-- Checked last, so nobody is asked for a PIN only to be told something else is wrong.
CREATE OR REPLACE FUNCTION public.assert_reason_and_pin(p_reason text)
RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF p_reason = '' THEN
    RAISE EXCEPTION 'Please give a reason';
  END IF;
  IF NOT public.finance_unlocked() THEN
    RAISE EXCEPTION 'Enter your finance PIN' USING ERRCODE = 'CCPIN';
  END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public.update_expense(p_expense_id uuid, p_changes jsonb, p_reason text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_fields constant text[] := ARRAY['branch_id', 'category_id', 'amount', 'payment_method', 'expense_date', 'notes'];
  v_old    public.expenses%ROWTYPE := public.expense_to_change(p_expense_id);
  v_new    public.expenses%ROWTYPE;
  v_reason text := left(btrim(COALESCE(p_reason, '')), 300);
BEGIN
  IF v_old.corrects_id IS NOT NULL THEN
    RAISE EXCEPTION 'A correction can''t be edited. Void it and make a new one';
  END IF;
  PERFORM public.assert_month_open(v_old.org_id, v_old.expense_date);

  -- Only the fields on the form, whatever else is sent.
  v_new := jsonb_populate_record(v_old, (
    SELECT COALESCE(jsonb_object_agg(key, value), '{}'::jsonb) FROM jsonb_each(p_changes) WHERE key = ANY (v_fields)
  ));
  IF v_new.expense_date IS NULL THEN
    RAISE EXCEPTION 'Please choose a date';
  END IF;
  PERFORM public.assert_month_open(v_old.org_id, v_new.expense_date);

  IF public.get_my_role() <> 'super_admin' AND v_new.branch_id IS DISTINCT FROM v_old.branch_id THEN
    RAISE EXCEPTION 'You can''t move this expense to another branch';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.branches WHERE id = v_new.branch_id AND org_id = v_old.org_id)
     OR (v_new.category_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.transaction_categories WHERE id = v_new.category_id AND org_id = v_old.org_id)) THEN
    RAISE EXCEPTION 'Something on this expense doesn''t belong to your church';
  END IF;
  IF to_jsonb(v_new) = to_jsonb(v_old) THEN
    RAISE EXCEPTION 'Nothing was changed';
  END IF;
  PERFORM public.assert_reason_and_pin(v_reason);

  PERFORM set_config('ccms.change_reason', v_reason, TRUE);
  UPDATE public.expenses SET
    branch_id      = v_new.branch_id,
    category_id    = v_new.category_id,
    amount         = v_new.amount,
    payment_method = v_new.payment_method,
    expense_date   = v_new.expense_date,
    notes          = v_new.notes,
    updated_at     = now()
  WHERE id = v_old.id;
  PERFORM set_config('ccms.change_reason', '', TRUE);
END;
$function$;

CREATE OR REPLACE FUNCTION public.void_expense(p_expense_id uuid, p_reason text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_expense public.expenses%ROWTYPE := public.expense_to_change(p_expense_id);
  v_reason  text := left(btrim(COALESCE(p_reason, '')), 300);
BEGIN
  PERFORM public.assert_month_open(v_expense.org_id, v_expense.expense_date);
  PERFORM public.assert_reason_and_pin(v_reason);

  PERFORM set_config('ccms.voiding', 'true', TRUE);
  UPDATE public.expenses SET
    is_voided      = true,
    voided_at      = now(),
    voided_by      = auth.uid(),
    voided_by_name = (SELECT full_name FROM public.profiles WHERE id = auth.uid()),
    voided_by_role = public.get_my_role(),
    void_reason    = v_reason
  WHERE id = v_expense.id;
  PERFORM set_config('ccms.voiding', 'false', TRUE);
END;
$function$;

-- The person gives the right amount; the difference is recorded today.
-- 0 means the expense should never have been there.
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
  VALUES (v_expense.org_id, v_expense.branch_id, v_expense.category_id, v_right - v_now, v_expense.payment_method, v_today, v_reason, auth.uid(), v_expense.id)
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

REVOKE ALL ON FUNCTION
  public.send_finance_alert(uuid, uuid[], text, uuid, jsonb, jsonb, text, uuid),
  public.expense_entry(public.expenses),
  public.expense_changes(public.expenses, public.expenses),
  public.log_expense_change(),
  public.guard_expenses(),
  public.expense_to_change(uuid),
  public.assert_reason_and_pin(text),
  public.update_expense(uuid, jsonb, text),
  public.void_expense(uuid, text),
  public.correct_expense(uuid, numeric, text)
FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION
  public.update_expense(uuid, jsonb, text),
  public.void_expense(uuid, text),
  public.correct_expense(uuid, numeric, text)
TO authenticated;

-- ─── Voided expenses don't count in the report functions ───────────────────

CREATE OR REPLACE FUNCTION public.get_expense_by_month(p_org_id uuid, p_year integer, p_months integer[], p_branch_id uuid DEFAULT NULL::uuid)
RETURNS TABLE(month text, salaries numeric, utilities numeric, events numeric, other_amount numeric)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  WITH wanted AS (
    SELECT TO_CHAR(make_date(p_year, m, 1), 'YYYY-MM') AS ym
    FROM unnest(p_months) AS m
    WHERE m BETWEEN 1 AND 12
  )
  SELECT
    w.ym,
    COALESCE(SUM(e.amount) FILTER (WHERE LOWER(tc.name) LIKE '%salar%'), 0),
    COALESCE(SUM(e.amount) FILTER (WHERE LOWER(tc.name) LIKE '%util%'), 0),
    COALESCE(SUM(e.amount) FILTER (WHERE LOWER(tc.name) LIKE '%event%'), 0),
    COALESCE(SUM(e.amount) FILTER (WHERE tc.name IS NULL OR (
      LOWER(tc.name) NOT LIKE '%salar%'
      AND LOWER(tc.name) NOT LIKE '%util%'
      AND LOWER(tc.name) NOT LIKE '%event%'
    )), 0)
  FROM wanted w
  LEFT JOIN expenses e
    ON TO_CHAR(DATE_TRUNC('month', e.expense_date), 'YYYY-MM') = w.ym
   AND e.org_id = p_org_id
   AND NOT e.is_voided
   AND (p_branch_id IS NULL OR e.branch_id = p_branch_id)
  LEFT JOIN transaction_categories tc ON tc.id = e.category_id
  WHERE p_org_id = get_my_org_id()
  GROUP BY w.ym
  ORDER BY w.ym;
$function$;

CREATE OR REPLACE FUNCTION public.get_expense_category_breakdown(p_org_id uuid, p_year integer, p_months integer[], p_branch_id uuid DEFAULT NULL::uuid)
RETURNS TABLE(category text, total numeric, cnt bigint)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT COALESCE(tc.name, 'Uncategorised'), COALESCE(SUM(e.amount), 0), COUNT(*) FILTER (WHERE e.corrects_id IS NULL)
  FROM expenses e
  LEFT JOIN transaction_categories tc ON tc.id = e.category_id
  WHERE e.org_id = p_org_id
    AND NOT e.is_voided
    AND p_org_id = get_my_org_id()
    AND (p_branch_id IS NULL OR e.branch_id = p_branch_id)
    AND DATE_PART('year', e.expense_date) = p_year
    AND DATE_PART('month', e.expense_date) = ANY(p_months)
  GROUP BY tc.name
  ORDER BY SUM(e.amount) DESC;
$function$;

CREATE OR REPLACE FUNCTION public.get_expense_summary(p_org_id uuid, p_year integer, p_months integer[], p_branch_id uuid DEFAULT NULL::uuid)
RETURNS TABLE(total_spent numeric, category_count bigint, biggest_month text)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  WITH scoped AS (
    SELECT e.amount, e.category_id, e.expense_date
    FROM expenses e
    WHERE e.org_id = p_org_id
      AND NOT e.is_voided
      AND p_org_id = get_my_org_id()
      AND (p_branch_id IS NULL OR e.branch_id = p_branch_id)
      AND DATE_PART('year', e.expense_date) = p_year
      AND DATE_PART('month', e.expense_date) = ANY(p_months)
  )
  SELECT
    COALESCE(SUM(amount), 0),
    COUNT(DISTINCT category_id),
    COALESCE((
      SELECT TO_CHAR(DATE_TRUNC('month', expense_date), 'YYYY-MM')
      FROM scoped
      GROUP BY DATE_TRUNC('month', expense_date)
      ORDER BY SUM(amount) DESC
      LIMIT 1
    ), '')
  FROM scoped;
$function$;
