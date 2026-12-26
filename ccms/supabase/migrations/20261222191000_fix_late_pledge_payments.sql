-- A part-payment on a pledge past its due date was refused: this function set
-- status 'overdue', which pledges_status_check doesn't allow. The app already
-- works out "overdue" from the due date, so an unpaid pledge simply stays active.
CREATE OR REPLACE FUNCTION public.recalc_pledge_amount_paid(p_pledge_id uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_total numeric(14,2);
BEGIN
  SELECT COALESCE(SUM(amount), 0) INTO v_total
  FROM public.pledge_payments
  WHERE pledge_id = p_pledge_id;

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
