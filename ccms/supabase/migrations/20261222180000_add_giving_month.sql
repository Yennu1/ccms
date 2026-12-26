-- The month a gift is FOR, kept apart from the date the money was received.
--   transaction_date = when the money came in (income)
--   credit_month     = the month the giving counts for, stored as the 1st
--   credit_note      = why it is for another month

ALTER TABLE public.transactions
  ADD COLUMN IF NOT EXISTS credit_month date,
  ADD COLUMN IF NOT EXISTS credit_note  text;

-- Every gift recorded so far counts for the month it was received.
UPDATE public.transactions
SET credit_month = date_trunc('month', COALESCE(transaction_date, created_at::date, CURRENT_DATE))::date
WHERE credit_month IS NULL;

ALTER TABLE public.transactions ALTER COLUMN credit_month SET NOT NULL;

ALTER TABLE public.transactions DROP CONSTRAINT IF EXISTS transactions_credit_month_first_day;
ALTER TABLE public.transactions ADD CONSTRAINT transactions_credit_month_first_day
  CHECK (EXTRACT(day FROM credit_month) = 1);

CREATE OR REPLACE FUNCTION public.set_giving_month()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
DECLARE
  v_received     date := date_trunc('month', COALESCE(NEW.transaction_date, CURRENT_DATE))::date;
  v_old_received date;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    v_old_received := date_trunc('month', COALESCE(OLD.transaction_date, CURRENT_DATE))::date;

    -- Neither the received month nor the giving month changed: nothing to do.
    IF NEW.credit_month IS NOT DISTINCT FROM OLD.credit_month AND v_received = v_old_received THEN
      RETURN NEW;
    END IF;

    -- An ordinary gift whose received date moved: its giving month moves with it.
    -- With a reason set, the month was chosen on purpose, so it stays.
    IF NEW.credit_month IS NOT DISTINCT FROM OLD.credit_month
       AND OLD.credit_month = v_old_received
       AND NEW.credit_note IS NULL THEN
      NEW.credit_month := v_received;
    END IF;
  END IF;

  NEW.credit_month := date_trunc('month', COALESCE(NEW.credit_month, v_received))::date;

  IF NEW.credit_month < v_received THEN
    RAISE EXCEPTION 'Giving can''t be for a month before it was received';
  END IF;
  IF NEW.credit_month > (v_received + interval '12 months')::date THEN
    RAISE EXCEPTION 'Giving can be for at most 12 months ahead';
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_set_giving_month ON public.transactions;
CREATE TRIGGER trg_set_giving_month
  BEFORE INSERT OR UPDATE ON public.transactions
  FOR EACH ROW EXECUTE FUNCTION public.set_giving_month();

CREATE INDEX IF NOT EXISTS idx_transactions_org_credit_month
  ON public.transactions USING btree (org_id, credit_month);
