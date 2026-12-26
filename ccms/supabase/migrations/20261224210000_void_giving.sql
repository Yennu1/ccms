-- Void replaces delete for giving. A voided gift stays on record with who
-- voided it, when and why, and stops counting in every total.

ALTER TABLE public.transactions
  ADD COLUMN IF NOT EXISTS is_voided      boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS voided_at      timestamptz,
  ADD COLUMN IF NOT EXISTS voided_by      uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  -- Kept as text too, so the name survives if that account is ever removed.
  ADD COLUMN IF NOT EXISTS voided_by_name text,
  ADD COLUMN IF NOT EXISTS voided_by_role text,
  ADD COLUMN IF NOT EXISTS void_reason    text;

CREATE INDEX IF NOT EXISTS idx_transactions_voided_by ON public.transactions USING btree (voided_by);

ALTER TABLE public.audit_logs
  ADD COLUMN IF NOT EXISTS actor_name text,
  ADD COLUMN IF NOT EXISTS actor_role text;

-- Nobody deletes a gift any more, not even a super admin.
DROP POLICY IF EXISTS transactions_delete ON public.transactions;

-- Marks a gift as voided. Only the database's own functions may call this.
CREATE OR REPLACE FUNCTION public.mark_transaction_voided(p_transaction_id uuid, p_reason text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM set_config('ccms.voiding', 'true', TRUE);
  UPDATE public.transactions SET
    is_voided      = true,
    voided_at      = now(),
    voided_by      = auth.uid(),
    voided_by_name = (SELECT full_name FROM public.profiles WHERE id = auth.uid()),
    voided_by_role = public.get_my_role(),
    void_reason    = p_reason
  WHERE id = p_transaction_id AND NOT is_voided;
  PERFORM set_config('ccms.voiding', 'false', TRUE);
END;
$function$;
REVOKE ALL ON FUNCTION public.mark_transaction_voided(uuid, text) FROM public, anon, authenticated;

-- What the Void button calls.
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

  PERFORM public.mark_transaction_voided(v_tx.id, v_reason);

  -- If it was a pledge payment, take it off the pledge as well.
  IF v_tx.pledge_payment_id IS NOT NULL THEN
    DELETE FROM public.pledge_payments WHERE id = v_tx.pledge_payment_id;
  END IF;
END;
$function$;
REVOKE ALL ON FUNCTION public.void_transaction(uuid, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.void_transaction(uuid, text) TO authenticated;

-- A voided gift can't be changed or brought back, and a gift can only be
-- voided through void_transaction.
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

DROP TRIGGER IF EXISTS trg_guard_voided_transactions ON public.transactions;
CREATE TRIGGER trg_guard_voided_transactions
  BEFORE INSERT OR UPDATE ON public.transactions
  FOR EACH ROW EXECUTE FUNCTION public.guard_voided_transactions();

-- Keeps a record of every edit and void: who, when, and what it was before.
CREATE OR REPLACE FUNCTION public.log_transaction_change()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_before jsonb;
  v_after  jsonb;
BEGIN
  SELECT jsonb_object_agg(o.key, o.value), jsonb_object_agg(o.key, n.value)
  INTO v_before, v_after
  FROM jsonb_each(to_jsonb(OLD)) o
  JOIN jsonb_each(to_jsonb(NEW)) n USING (key)
  WHERE o.value IS DISTINCT FROM n.value AND o.key <> 'updated_at';

  -- Nothing changed, or only a link on an already voided gift went blank.
  IF v_before IS NULL OR OLD.is_voided THEN
    RETURN NULL;
  END IF;

  INSERT INTO public.audit_logs (org_id, actor_id, actor_name, actor_role, action, table_name, record_id, old_data, new_data)
  VALUES (
    NEW.org_id,
    (SELECT id FROM public.profiles WHERE id = auth.uid()),
    (SELECT full_name FROM public.profiles WHERE id = auth.uid()),
    public.get_my_role(),
    CASE WHEN NEW.is_voided AND NOT OLD.is_voided THEN 'voided' ELSE 'edited' END,
    'transactions', NEW.id, v_before, v_after
  );
  RETURN NULL;
END;
$function$;
REVOKE ALL ON FUNCTION public.log_transaction_change() FROM public, anon, authenticated;

DROP TRIGGER IF EXISTS trg_log_transaction_change ON public.transactions;
CREATE TRIGGER trg_log_transaction_change
  AFTER UPDATE ON public.transactions
  FOR EACH ROW EXECUTE FUNCTION public.log_transaction_change();

-- Removing a pledge payment used to delete its gift. Now it voids it.
CREATE OR REPLACE FUNCTION public.on_pledge_payment_delete()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_tx uuid;
BEGIN
  IF current_setting('ccms.pledge_deleting', TRUE) IS DISTINCT FROM 'true' THEN
    FOR v_tx IN SELECT id FROM public.transactions WHERE pledge_payment_id = OLD.id AND NOT is_voided LOOP
      PERFORM public.mark_transaction_voided(v_tx, 'Pledge payment removed');
    END LOOP;
  END IF;
  RETURN OLD;
END;
$function$;

-- The pledge's paid amount was worked out before the payment was gone, so it
-- never went down. It is now worked out after.
CREATE OR REPLACE FUNCTION public.on_pledge_payment_deleted()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF current_setting('ccms.pledge_deleting', TRUE) IS DISTINCT FROM 'true' THEN
    PERFORM public.recalc_pledge_amount_paid(OLD.pledge_id);
  END IF;
  RETURN NULL;
END;
$function$;

DROP TRIGGER IF EXISTS trg_pledge_payment_deleted ON public.pledge_payments;
CREATE TRIGGER trg_pledge_payment_deleted
  AFTER DELETE ON public.pledge_payments
  FOR EACH ROW EXECUTE FUNCTION public.on_pledge_payment_deleted();

-- Voided gifts stop counting in every figure.

CREATE OR REPLACE FUNCTION public.get_monthly_giving(p_org_id uuid, p_branch_id uuid DEFAULT NULL::uuid, p_months integer DEFAULT 12)
RETURNS TABLE(month text, total numeric)
LANGUAGE sql STABLE
AS $function$
  WITH months AS (
    SELECT (date_trunc('month', CURRENT_DATE) - (n || ' months')::interval)::date AS mo
    FROM generate_series(0, p_months - 1) AS n
  )
  SELECT TO_CHAR(m.mo, 'YYYY-MM'), COALESCE(SUM(t.amount), 0)
  FROM months m
  LEFT JOIN public.transactions t
    ON t.credit_month = m.mo
    AND t.org_id = p_org_id AND NOT t.is_voided
    AND p_org_id = public.get_my_org_id()
    AND (p_branch_id IS NULL OR t.branch_id = p_branch_id)
  GROUP BY m.mo
  ORDER BY m.mo;
$function$;

CREATE OR REPLACE FUNCTION public.get_category_breakdown(p_org_id uuid, p_branch_id uuid DEFAULT NULL::uuid, p_start date DEFAULT NULL::date, p_end date DEFAULT NULL::date)
RETURNS TABLE(category text, total numeric)
LANGUAGE sql STABLE
AS $function$
  SELECT COALESCE(tc.name, 'Other'), COALESCE(SUM(t.amount), 0)
  FROM transactions t
  LEFT JOIN transaction_categories tc ON tc.id = t.category_id
  WHERE t.org_id = p_org_id AND NOT t.is_voided AND p_org_id = get_my_org_id() AND (p_branch_id IS NULL OR t.branch_id = p_branch_id)
    AND (p_start IS NULL OR t.credit_month >= date_trunc('month', p_start)::date)
    AND (p_end IS NULL OR t.credit_month <= p_end)
  GROUP BY COALESCE(tc.name, 'Other') ORDER BY SUM(t.amount) DESC;
$function$;

CREATE OR REPLACE FUNCTION public.get_giving_by_branch(p_org_id uuid, p_start date DEFAULT NULL::date, p_end date DEFAULT NULL::date)
RETURNS TABLE(branch_id uuid, branch_name text, total numeric)
LANGUAGE sql STABLE
AS $function$
  SELECT b.id, b.name, COALESCE(SUM(t.amount), 0) AS total
  FROM branches b
  LEFT JOIN transactions t ON t.branch_id = b.id AND t.org_id = p_org_id AND NOT t.is_voided
    AND (p_start IS NULL OR t.credit_month >= date_trunc('month', p_start)::date)
    AND (p_end IS NULL OR t.credit_month <= p_end)
  WHERE b.org_id = p_org_id AND p_org_id = get_my_org_id()
  GROUP BY b.id, b.name ORDER BY 3 DESC;
$function$;

CREATE OR REPLACE FUNCTION public.get_top_givers(p_org_id uuid, p_branch_id uuid DEFAULT NULL::uuid, p_start date DEFAULT NULL::date, p_end date DEFAULT NULL::date, p_limit integer DEFAULT 25)
RETURNS TABLE(member_id uuid, first_name text, last_name text, member_number text, branch_name text, total_given numeric, gift_count bigint, last_gift_date date)
LANGUAGE sql STABLE
AS $function$
  SELECT m.id, m.first_name, m.last_name, m.member_number,
    br.name, SUM(t.amount), COUNT(t.id), MAX(t.transaction_date)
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

CREATE OR REPLACE FUNCTION public.get_branch_comparison(p_org_id uuid, p_start date DEFAULT NULL::date, p_end date DEFAULT NULL::date)
RETURNS TABLE(branch_id uuid, branch_name text, member_count bigint, monthly_giving numeric, attendance_rate numeric)
LANGUAGE sql STABLE
AS $function$
  SELECT b.id, b.name, mem.cnt, giv.total,
    CASE WHEN ev.expected > 0 THEN ROUND(att.present::numeric / ev.expected * 100, 1) ELSE 0 END
  FROM branches b
  CROSS JOIN LATERAL (
    SELECT COUNT(*) AS cnt FROM members m
    WHERE m.branch_id = b.id AND m.org_id = p_org_id AND m.membership_status = 'active'
  ) mem
  CROSS JOIN LATERAL (
    SELECT COALESCE(SUM(t.amount), 0) AS total FROM transactions t
    WHERE t.branch_id = b.id AND t.org_id = p_org_id AND NOT t.is_voided
      AND (p_start IS NULL OR t.credit_month >= date_trunc('month', p_start)::date)
      AND (p_end IS NULL OR t.credit_month <= p_end)
  ) giv
  CROSS JOIN LATERAL (
    SELECT COALESCE(SUM(e.expected_attendance), 0) AS expected FROM events e
    WHERE e.branch_id = b.id AND e.org_id = p_org_id
      AND (p_start IS NULL OR e.starts_at::date >= p_start)
      AND (p_end IS NULL OR e.starts_at::date <= p_end)
  ) ev
  CROSS JOIN LATERAL (
    SELECT COUNT(*) AS present FROM attendance a
    JOIN events e ON e.id = a.event_id
    WHERE e.branch_id = b.id AND e.org_id = p_org_id AND a.org_id = p_org_id
      AND (p_start IS NULL OR e.starts_at::date >= p_start)
      AND (p_end IS NULL OR e.starts_at::date <= p_end)
  ) att
  WHERE b.org_id = p_org_id AND p_org_id = get_my_org_id()
  ORDER BY mem.cnt DESC;
$function$;
