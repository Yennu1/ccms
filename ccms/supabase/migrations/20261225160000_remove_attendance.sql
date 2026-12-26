-- Attendance is gone from the app.
--   * The attendance table and events.expected_attendance stay, with every old
--     record in them. Nobody can read or change them through the app any more.
--   * To bring it back, recreate the policies and functions from the earlier migrations.

DROP POLICY IF EXISTS attendance_select ON public.attendance;
DROP POLICY IF EXISTS attendance_insert ON public.attendance;
DROP POLICY IF EXISTS attendance_update ON public.attendance;
DROP POLICY IF EXISTS attendance_delete ON public.attendance;
REVOKE ALL ON public.attendance FROM anon, authenticated;

COMMENT ON TABLE public.attendance IS 'Old records only. Attendance was removed from the app in December 2026.';

DROP FUNCTION IF EXISTS public.get_weekly_attendance(uuid, uuid, integer);
DROP FUNCTION IF EXISTS public.get_attendance_by_event_type(uuid, uuid, date, date);
DROP FUNCTION IF EXISTS public.get_members_at_risk(uuid, uuid, integer, integer);

-- Same figures as before, without the attendance rate.
DROP FUNCTION IF EXISTS public.get_branch_comparison(uuid, date, date);
CREATE FUNCTION public.get_branch_comparison(p_org_id uuid, p_start date DEFAULT NULL::date, p_end date DEFAULT NULL::date)
RETURNS TABLE(branch_id uuid, branch_name text, member_count bigint, monthly_giving numeric)
LANGUAGE sql STABLE
AS $function$
  SELECT b.id, b.name, mem.cnt, giv.total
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
  WHERE b.org_id = p_org_id AND p_org_id = get_my_org_id()
  ORDER BY mem.cnt DESC;
$function$;
