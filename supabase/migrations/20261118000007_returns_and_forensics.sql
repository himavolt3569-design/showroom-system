-- ============================================================================
-- Migration 007: RMA Returns, Customer Refunds & Damage Quarantine RPC
-- Central Showroom Enterprise ERP
-- ============================================================================

CREATE OR REPLACE FUNCTION public.process_inventory_return(
  p_idempotency_key TEXT,
  p_barcode TEXT,
  p_return_type TEXT, -- 'RETURN_TO_SHOWROOM' | 'RETURN_FROM_CUSTOMER' | 'DAMAGE_QUARANTINE'
  p_quantity INTEGER DEFAULT 1,
  p_is_defective BOOLEAN DEFAULT false,
  p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_role public.user_role;
  v_barcode public.barcode_registry%ROWTYPE;
  v_shop_org public.organizations%ROWTYPE;
  v_hq_org public.organizations%ROWTYPE;
  v_counterparty_id UUID;
  v_unit_cost NUMERIC(14,2);
  v_total_credit NUMERIC(14,2);
  v_clean_code TEXT;
  v_qty INTEGER;
  v_existing public.inventory_ledger_events%ROWTYPE;
BEGIN
  IF auth.uid() IS NOT NULL THEN
    v_role := public.auth_role();
    IF v_role NOT IN ('SUPER_ADMIN', 'SHOWROOM_ADMIN', 'DISPATCH_OFFICER', 'PROVINCE_MANAGER', 'SHOPKEEPER') THEN
      RAISE EXCEPTION 'Unauthorized role for processing returns or damage quarantine.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  IF p_idempotency_key IS NULL OR TRIM(p_idempotency_key) = '' THEN
    RAISE EXCEPTION 'idempotency_key is required.';
  END IF;

  SELECT * INTO v_existing
  FROM public.inventory_ledger_events
  WHERE idempotency_key = p_idempotency_key || '-RET';

  IF FOUND THEN
    RETURN jsonb_build_object(
      'status', 'DUPLICATE_IGNORED',
      'barcode', p_barcode,
      'ledger_event_id', v_existing.id
    );
  END IF;

  v_clean_code := UPPER(TRIM(p_barcode));
  v_qty := GREATEST(1, COALESCE(p_quantity, 1));

  SELECT * INTO v_barcode
  FROM public.barcode_registry
  WHERE barcode_string = v_clean_code
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Barcode % not found in registry.', v_clean_code;
  END IF;

  IF v_barcode.barcode_type = 'MASTER_CARTON' THEN
    RAISE EXCEPTION 'Process returns using individual unit or lot barcodes rather than Master Carton %.', v_clean_code;
  END IF;

  SELECT * INTO v_shop_org FROM public.organizations WHERE id = v_barcode.current_holder_org_id;
  SELECT * INTO v_hq_org FROM public.organizations WHERE org_type = 'SHOWROOM_HQ' AND deleted_at IS NULL LIMIT 1;

  IF auth.uid() IS NOT NULL AND v_role = 'SHOPKEEPER' THEN
    IF v_barcode.current_holder_org_id <> public.auth_org_id() THEN
      RAISE EXCEPTION 'Shopkeepers may only process returns for barcodes held by their own shop.'
        USING ERRCODE = '42501';
    END IF;
  ELSIF auth.uid() IS NOT NULL AND v_role = 'PROVINCE_MANAGER' THEN
    IF v_shop_org.province_id <> public.auth_province_id() THEN
      RAISE EXCEPTION 'Province Managers may only process returns inside their assigned province.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  -- Resolve settlement unit cost
  SELECT dmi.unit_price, dm.from_org_id
  INTO v_unit_cost, v_counterparty_id
  FROM public.dispatch_manifest_items dmi
  JOIN public.dispatch_manifests dm ON dm.id = dmi.manifest_id
  WHERE dmi.barcode_id = v_barcode.id
  ORDER BY dmi.created_at DESC
  LIMIT 1;

  IF v_unit_cost IS NULL THEN
    SELECT unit_price INTO v_unit_cost
    FROM public.product_price_tiers
    WHERE product_id = v_barcode.product_id AND tier = 'WHOLESALE' AND is_active = true
    LIMIT 1;
  END IF;

  v_unit_cost := COALESCE(v_unit_cost, 0.00);
  v_counterparty_id := COALESCE(v_counterparty_id, v_shop_org.parent_org_id, v_hq_org.id);
  v_total_credit := v_qty * v_unit_cost;

  IF p_return_type = 'RETURN_TO_SHOWROOM' THEN
    IF v_barcode.status NOT IN ('AT_SHOPKEEPER', 'AT_SUB_DEALER', 'RETURNED') THEN
      RAISE EXCEPTION 'Barcode % cannot be returned to showroom from status %.', v_clean_code, v_barcode.status;
    END IF;
    IF v_barcode.remaining_quantity < v_qty THEN
      RAISE EXCEPTION 'Insufficient quantity remaining on % (remaining: %, requested: %).',
        v_clean_code, v_barcode.remaining_quantity, v_qty;
    END IF;
    IF v_hq_org.id IS NULL THEN
      RAISE EXCEPTION 'Central Showroom HQ not found.';
    END IF;

    INSERT INTO public.inventory_ledger_events (
      idempotency_key, org_id, counterparty_org_id, product_id, barcode_id,
      event_type, quantity_delta, unit_valuation, reference_type, reference_id,
      performed_by, metadata
    ) VALUES (
      p_idempotency_key || '-RET',
      v_shop_org.id, v_hq_org.id, v_barcode.product_id, v_barcode.id,
      'RETURN_TO_SHOWROOM', -v_qty, v_unit_cost, 'RMA_RETURN', v_barcode.id,
      auth.uid(), jsonb_build_object('defective', p_is_defective, 'reason', p_reason)
    );

    INSERT INTO public.inventory_ledger_events (
      idempotency_key, org_id, counterparty_org_id, product_id, barcode_id,
      event_type, quantity_delta, unit_valuation, reference_type, reference_id,
      performed_by, metadata
    ) VALUES (
      p_idempotency_key || '-HQIN',
      v_hq_org.id, v_shop_org.id, v_barcode.product_id, v_barcode.id,
      CASE WHEN p_is_defective THEN 'DAMAGE_QUARANTINE'::public.inventory_event_type ELSE 'RECEIVE_IN'::public.inventory_event_type END,
      CASE WHEN p_is_defective THEN -v_qty ELSE v_qty END,
      v_unit_cost, 'RMA_RETURN', v_barcode.id, auth.uid(),
      jsonb_build_object('source', 'IN_TRANSIT', 'defective', p_is_defective, 'reason', p_reason)
    );

    IF v_barcode.remaining_quantity = v_qty THEN
      UPDATE public.barcode_registry
      SET status = CASE WHEN p_is_defective THEN 'DAMAGED'::public.barcode_status ELSE 'IN_SHOWROOM'::public.barcode_status END,
          current_holder_org_id = v_hq_org.id,
          current_manifest_id = NULL
      WHERE id = v_barcode.id;
    ELSE
      UPDATE public.barcode_registry
      SET remaining_quantity = remaining_quantity - v_qty
      WHERE id = v_barcode.id;
    END IF;

    IF v_counterparty_id IS NOT NULL AND v_counterparty_id <> v_shop_org.id AND v_total_credit > 0 THEN
      INSERT INTO public.financial_settlements_ledger (
        idempotency_key, shop_org_id, counterparty_org_id, entry_type,
        dispatched_value_delta, unsold_inventory_value_delta, payable_debit_delta,
        reference_type, reference_id, description, recorded_by
      ) VALUES (
        p_idempotency_key || '-FIN',
        v_shop_org.id, v_counterparty_id, 'RETURN_CREDIT_NOTE',
        -v_total_credit, -v_total_credit,
        CASE WHEN v_shop_org.settlement_mode = 'CREDIT_WHOLESALE' THEN -v_total_credit ELSE 0.00 END,
        'RMA_RETURN', v_barcode.id,
        format('RMA return to Central Showroom (%s × %s)', v_qty, v_clean_code),
        auth.uid()
      );
    END IF;

  ELSIF p_return_type = 'RETURN_FROM_CUSTOMER' THEN
    IF v_barcode.status <> 'SOLD' AND v_barcode.remaining_quantity + v_qty > v_barcode.initial_quantity THEN
      RAISE EXCEPTION 'Cannot return % units: exceeds initial barcode quantity (%).', v_qty, v_barcode.initial_quantity;
    END IF;

    INSERT INTO public.inventory_ledger_events (
      idempotency_key, org_id, counterparty_org_id, product_id, barcode_id,
      event_type, quantity_delta, unit_valuation, reference_type, reference_id,
      performed_by, metadata
    ) VALUES (
      p_idempotency_key || '-RET',
      v_shop_org.id, NULL, v_barcode.product_id, v_barcode.id,
      'RETURN_FROM_CUSTOMER', v_qty, v_unit_cost, 'CUSTOMER_RMA', v_barcode.id,
      auth.uid(), jsonb_build_object('defective', p_is_defective, 'reason', p_reason)
    );

    IF p_is_defective THEN
      INSERT INTO public.inventory_ledger_events (
        idempotency_key, org_id, counterparty_org_id, product_id, barcode_id,
        event_type, quantity_delta, unit_valuation, reference_type, reference_id,
        performed_by, metadata
      ) VALUES (
        p_idempotency_key || '-DMG',
        v_shop_org.id, NULL, v_barcode.product_id, v_barcode.id,
        'DAMAGE_QUARANTINE', -v_qty, v_unit_cost, 'CUSTOMER_RMA', v_barcode.id,
        auth.uid(), jsonb_build_object('reason', p_reason)
      );

      UPDATE public.barcode_registry
      SET status = CASE WHEN remaining_quantity = 0 THEN 'DAMAGED'::public.barcode_status ELSE status END
      WHERE id = v_barcode.id;
    ELSE
      UPDATE public.barcode_registry
      SET status = CASE WHEN v_shop_org.org_type = 'SUB_DEALER' THEN 'AT_SUB_DEALER'::public.barcode_status ELSE 'AT_SHOPKEEPER'::public.barcode_status END,
          remaining_quantity = remaining_quantity + v_qty
      WHERE id = v_barcode.id;
    END IF;

    IF v_counterparty_id IS NOT NULL AND v_counterparty_id <> v_shop_org.id AND v_total_credit > 0 THEN
      INSERT INTO public.financial_settlements_ledger (
        idempotency_key, shop_org_id, counterparty_org_id, entry_type,
        realized_sold_value_delta, unsold_inventory_value_delta, payable_debit_delta,
        reference_type, reference_id, description, recorded_by
      ) VALUES (
        p_idempotency_key || '-FIN',
        v_shop_org.id, v_counterparty_id, 'RETURN_CREDIT_NOTE',
        -v_total_credit,
        CASE WHEN p_is_defective THEN 0.00 ELSE v_total_credit END,
        CASE WHEN v_shop_org.settlement_mode = 'CREDIT_WHOLESALE' THEN 0.00 ELSE -v_total_credit END,
        'CUSTOMER_RMA', v_barcode.id,
        format('Customer return credit note (%s × %s)', v_qty, v_clean_code),
        auth.uid()
      );
    END IF;

  ELSIF p_return_type = 'DAMAGE_QUARANTINE' THEN
    IF v_barcode.status NOT IN ('IN_SHOWROOM', 'AT_SHOPKEEPER', 'AT_SUB_DEALER', 'RETURNED') THEN
      RAISE EXCEPTION 'Barcode % cannot be quarantined from status %.', v_clean_code, v_barcode.status;
    END IF;
    IF v_barcode.remaining_quantity < v_qty THEN
      RAISE EXCEPTION 'Insufficient quantity on % (remaining: %, requested: %).',
        v_clean_code, v_barcode.remaining_quantity, v_qty;
    END IF;

    INSERT INTO public.inventory_ledger_events (
      idempotency_key, org_id, counterparty_org_id, product_id, barcode_id,
      event_type, quantity_delta, unit_valuation, reference_type, reference_id,
      performed_by, metadata
    ) VALUES (
      p_idempotency_key || '-RET',
      v_shop_org.id, NULL, v_barcode.product_id, v_barcode.id,
      'DAMAGE_QUARANTINE', -v_qty, v_unit_cost, 'DAMAGE_QUARANTINE', v_barcode.id,
      auth.uid(), jsonb_build_object('reason', p_reason)
    );

    UPDATE public.barcode_registry
    SET remaining_quantity = remaining_quantity - v_qty,
        status = CASE WHEN (remaining_quantity - v_qty) = 0 THEN 'DAMAGED'::public.barcode_status ELSE status END
    WHERE id = v_barcode.id;
  ELSE
    RAISE EXCEPTION 'Unsupported return_type: %.', p_return_type;
  END IF;

  RETURN jsonb_build_object(
    'status', 'PROCESSED',
    'barcode', v_clean_code,
    'return_type', p_return_type,
    'quantity', v_qty,
    'credit_note_npr', v_total_credit
  );
END;
$$;

REVOKE ALL ON FUNCTION public.process_inventory_return(TEXT, TEXT, TEXT, INTEGER, BOOLEAN, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.process_inventory_return(TEXT, TEXT, TEXT, INTEGER, BOOLEAN, TEXT) TO authenticated;
