-- Giving figures now count for the month a gift is FOR (credit_month),
-- not the date it was received. Finance and the Income & Expenditure account
-- don't use these functions and stay on transaction_date.
-- credit_month is always the 1st, so p_start is taken back to the 1st too.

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
    AND t.org_id = p_org_id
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
  WHERE t.org_id = p_org_id AND p_org_id = get_my_org_id() AND (p_branch_id IS NULL OR t.branch_id = p_branch_id)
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
  LEFT JOIN transactions t ON t.branch_id = b.id AND t.org_id = p_org_id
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
  WHERE t.org_id = p_org_id AND p_org_id = get_my_org_id() AND t.member_id IS NOT NULL AND t.is_collective IS NOT TRUE
    AND (p_branch_id IS NULL OR t.branch_id = p_branch_id)
    AND (p_start IS NULL OR t.credit_month >= date_trunc('month', p_start)::date)
    AND (p_end IS NULL OR t.credit_month <= p_end)
  GROUP BY m.id, m.first_name, m.last_name, m.member_number, br.name
  ORDER BY SUM(t.amount) DESC LIMIT p_limit;
$function$;

-- Also fixes a bug: joining members, gifts and events together counted every
-- gift once per member. Each figure is now worked out on its own.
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
    WHERE t.branch_id = b.id AND t.org_id = p_org_id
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
