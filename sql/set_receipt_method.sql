-- Saves the method label on a receipt of the signed-in company. No ledger effect. Safe to run twice.
CREATE OR REPLACE FUNCTION public.set_receipt_method(p_receipt_id integer, p_method text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF p_method NOT IN ('Cash','Bank Transfer','Cheque','Online') THEN
    RAISE EXCEPTION 'Unknown payment method';
  END IF;
  UPDATE receipts SET payment_method = p_method
   WHERE id = p_receipt_id AND company_id = public.current_company_id();
  RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION public.set_receipt_method(integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_receipt_method(integer, text) TO authenticated;
