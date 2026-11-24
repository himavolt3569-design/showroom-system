-- ============================================================================
-- Phase 1 / Migration 004: Transactional RPC Functions (SECURITY DEFINER)
-- Showroom A Enterprise ERP (Multi-Tenant, Offline-First, Ledger-Backed)
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Helper: Compute Deterministic 4-Char HMAC Checksum for Barcode Schema
-- Schema: SRA-[PROVINCE_CODE]-[BATCH_ID]-[SKU_CODE]-[UNIT_OR_LOT_ID]-[HMAC_4CHAR]
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.compute_barcode_hmac(p_payload TEXT)
RETURNS CHAR(4)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_secret TEXT;
  v_digest BYTEA;
BEGIN
  v_secret := COALESCE(
    NULLIF(current_setting('app.barcode_hmac_secret', true), ''),
    'SRA-NEPAL-ERP-DEFAULT-HMAC-KEY-2083'
  );
  v_digest := hmac(p_payload::bytea, v_secret::bytea, 'sha256');
  RETURN UPPER(SUBSTRING(encode(v_digest, 'hex') FROM 1 FOR 4))::CHAR(4);
END;
$$;

-- ----------------------------------------------------------------------------
-- RPC 1: generate_barcode_batch
-- Mints SERIALIZED or BATCH_QUANTITY barcodes + optional MASTER_CARTON at Showroom A
-- and appends INITIAL_STOCK to inventory_ledger_events.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.generate_barcode_batch(
  p_product_id UUID,
  p_showroom_org_id UUID,
  p_province_code TEXT,
  p_batch_id TEXT,
  p_quantity INTEGER,
  p_unit_valuation NUMERIC(14,2) DEFAULT NULL,
  p_create_master_carton BOOLEAN DEFAULT false,
  p_manufactured_at DATE DEFAULT NULL,
  p_expires_at DATE DEFAULT NULL,
  p_idempotency_key TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_role public.user_role;
  v_org public.organizations%ROWTYPE;
  v_product public.products%ROWTYPE;
  v_existing_event public.inventory_ledger_events%ROWTYPE;
  v_valuation NUMERIC(14,2);
  v_prov_code TEXT;
  v_batch_clean TEXT;
  v_sku_clean TEXT;
  v_idem_key TEXT;
  v_carton_id UUID := NULL;
  v_carton_barcode TEXT := NULL;
  v_existing_count INTEGER := 0;
  v_unit_id TEXT;
  v_raw_base TEXT;
  v_hmac CHAR(4);
  v_full_barcode TEXT;
  v_qr_sig TEXT;
  v_qr_payload TEXT;
  v_new_id UUID;
  v_generated_barcodes JSONB := '[]'::jsonb;
  i INTEGER;
BEGIN
  IF auth.uid() IS NOT NULL THEN
    v_role := public.auth_role();
    IF v_role NOT IN ('SUPER_ADMIN', 'SHOWROOM_ADMIN', 'DISPATCH_OFFICER') THEN
      RAISE EXCEPTION 'Unauthorized: only HQ admins or dispatch officers may generate barcodes.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  IF p_quantity IS NULL OR p_quantity <= 0 THEN
    RAISE EXCEPTION 'Quantity must be greater than zero.';
  END IF;

  v_idem_key := COALESCE(NULLIF(TRIM(p_idempotency_key), ''), 'INIT-' || gen_random_uuid()::text);

  SELECT * INTO v_existing_event
  FROM public.inventory_ledger_events
  WHERE idempotency_key = v_idem_key;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'status', 'DUPLICATE_IGNORED',
      'ledger_event_id', v_existing_event.id,
      'product_id', v_existing_event.product_id,
      'total_units', v_existing_event.quantity_delta
    );
  END IF;

  SELECT * INTO v_org
  FROM public.organizations
  WHERE id = p_showroom_org_id AND deleted_at IS NULL AND is_active = true;

  IF NOT FOUND OR v_org.org_type NOT IN ('SHOWROOM_HQ', 'REGIONAL_WAREHOUSE') THEN
    RAISE EXCEPTION 'Target origin organization must be an active Showroom HQ or Regional Warehouse.';
  END IF;

  SELECT * INTO v_product
  FROM public.products
  WHERE id = p_product_id AND deleted_at IS NULL AND is_active = true;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Product % not found or inactive.', p_product_id;
  END IF;

  IF p_unit_valuation IS NOT NULL THEN
    v_valuation := p_unit_valuation;
  ELSE
    SELECT unit_price INTO v_valuation
    FROM public.product_price_tiers
    WHERE product_id = p_product_id AND tier = 'WHOLESALE' AND is_active = true
    LIMIT 1;
    v_valuation := COALESCE(v_valuation, 0.00);
  END IF;

  v_prov_code := UPPER(REGEXP_REPLACE(TRIM(p_province_code), '[^A-Za-z0-9]', '', 'g'));
  v_batch_clean := UPPER(REGEXP_REPLACE(TRIM(p_batch_id), '[^A-Za-z0-9]', '', 'g'));
  v_sku_clean := UPPER(REGEXP_REPLACE(TRIM(v_product.sku_code), '[^A-Za-z0-9]', '', 'g'));

  IF p_create_master_carton THEN
    SELECT COUNT(*) INTO v_existing_count
    FROM public.barcode_registry
    WHERE batch_id = v_batch_clean AND sku_code = v_sku_clean AND barcode_type = 'MASTER_CARTON';

    v_unit_id := 'BOX' || LPAD((v_existing_count + 1)::text, 3, '0');
    v_raw_base := format('SRA-%s-%s-%s-%s', v_prov_code, v_batch_clean, v_sku_clean, v_unit_id);
    v_hmac := public.compute_barcode_hmac(v_raw_base);
    v_carton_barcode := v_raw_base || '-' || v_hmac;
    v_qr_sig := encode(hmac(v_carton_barcode::bytea, 'SRA-QR-V1'::bytea, 'sha256'), 'hex');
    v_qr_payload := jsonb_build_object(
      'v', 1,
      'type', 'MASTER_CARTON',
      'b', v_carton_barcode,
      'sku', v_sku_clean,
      'batch', v_batch_clean,
      'qty', p_quantity,
      'sig', SUBSTRING(v_qr_sig FROM 1 FOR 8)
    )::text;

    INSERT INTO public.barcode_registry (
      barcode_string, qr_signed_payload, barcode_type, tracking_mode, product_id,
      province_code, batch_id, sku_code, unit_or_lot_id, hmac_checksum,
      initial_quantity, remaining_quantity, status, current_holder_org_id,
      manufactured_at, expires_at, created_by
    ) VALUES (
      v_carton_barcode, v_qr_payload, 'MASTER_CARTON', v_product.tracking_mode, p_product_id,
      v_prov_code, v_batch_clean, v_sku_clean, v_unit_id, v_hmac,
      p_quantity, p_quantity, 'IN_SHOWROOM', p_showroom_org_id,
      p_manufactured_at, p_expires_at, auth.uid()
    )
    RETURNING id INTO v_carton_id;
  END IF;

  IF v_product.tracking_mode = 'SERIALIZED' THEN
    SELECT COUNT(*) INTO v_existing_count
    FROM public.barcode_registry
    WHERE batch_id = v_batch_clean AND sku_code = v_sku_clean AND barcode_type = 'UNIT_SERIAL';

    FOR i IN 1..p_quantity LOOP
      v_unit_id := 'U' || LPAD((v_existing_count + i)::text, 4, '0');
      v_raw_base := format('SRA-%s-%s-%s-%s', v_prov_code, v_batch_clean, v_sku_clean, v_unit_id);
      v_hmac := public.compute_barcode_hmac(v_raw_base);
      v_full_barcode := v_raw_base || '-' || v_hmac;
      v_qr_sig := encode(hmac(v_full_barcode::bytea, 'SRA-QR-V1'::bytea, 'sha256'), 'hex');
      v_qr_payload := jsonb_build_object(
        'v', 1,
        'type', 'UNIT_SERIAL',
        'b', v_full_barcode,
        'sku', v_sku_clean,
        'batch', v_batch_clean,
        'qty', 1,
        'sig', SUBSTRING(v_qr_sig FROM 1 FOR 8)
      )::text;

      INSERT INTO public.barcode_registry (
        barcode_string, qr_signed_payload, barcode_type, tracking_mode, product_id,
        parent_pack_barcode_id, province_code, batch_id, sku_code, unit_or_lot_id,
        serial_number, hmac_checksum, initial_quantity, remaining_quantity,
        status, current_holder_org_id, manufactured_at, expires_at, created_by
      ) VALUES (
        v_full_barcode, v_qr_payload, 'UNIT_SERIAL', 'SERIALIZED', p_product_id,
        v_carton_id, v_prov_code, v_batch_clean, v_sku_clean, v_unit_id,
        v_batch_clean || '-' || v_unit_id, v_hmac, 1, 1,
        'IN_SHOWROOM', p_showroom_org_id, p_manufactured_at, p_expires_at, auth.uid()
      )
      RETURNING id INTO v_new_id;

      v_generated_barcodes := v_generated_barcodes || jsonb_build_array(
        jsonb_build_object('id', v_new_id, 'barcode', v_full_barcode, 'qty', 1)
      );
    END LOOP;
  ELSE
    SELECT COUNT(*) INTO v_existing_count
    FROM public.barcode_registry
    WHERE batch_id = v_batch_clean AND sku_code = v_sku_clean AND barcode_type = 'BATCH_LOT';

    v_unit_id := 'L' || LPAD((v_existing_count + 1)::text, 4, '0');
    v_raw_base := format('SRA-%s-%s-%s-%s', v_prov_code, v_batch_clean, v_sku_clean, v_unit_id);
    v_hmac := public.compute_barcode_hmac(v_raw_base);
    v_full_barcode := v_raw_base || '-' || v_hmac;
    v_qr_sig := encode(hmac(v_full_barcode::bytea, 'SRA-QR-V1'::bytea, 'sha256'), 'hex');
    v_qr_payload := jsonb_build_object(
      'v', 1,
      'type', 'BATCH_LOT',
      'b', v_full_barcode,
      'sku', v_sku_clean,
      'batch', v_batch_clean,
      'qty', p_quantity,
      'sig', SUBSTRING(v_qr_sig FROM 1 FOR 8)
    )::text;

    INSERT INTO public.barcode_registry (
      barcode_string, qr_signed_payload, barcode_type, tracking_mode, product_id,
      parent_pack_barcode_id, province_code, batch_id, sku_code, unit_or_lot_id,
      hmac_checksum, initial_quantity, remaining_quantity, status,
      current_holder_org_id, manufactured_at, expires_at, created_by
    ) VALUES (
      v_full_barcode, v_qr_payload, 'BATCH_LOT', 'BATCH_QUANTITY', p_product_id,
      v_carton_id, v_prov_code, v_batch_clean, v_sku_clean, v_unit_id,
      v_hmac, p_quantity, p_quantity, 'IN_SHOWROOM',
      p_showroom_org_id, p_manufactured_at, p_expires_at, auth.uid()
    )
    RETURNING id INTO v_new_id;

    v_generated_barcodes := jsonb_build_array(
      jsonb_build_object('id', v_new_id, 'barcode', v_full_barcode, 'qty', p_quantity)
    );
  END IF;

  INSERT INTO public.inventory_ledger_events (
    idempotency_key, org_id, product_id, barcode_id, event_type,
    quantity_delta, unit_valuation, reference_type, reference_id,
    performed_by, metadata
  ) VALUES (
    v_idem_key, p_showroom_org_id, p_product_id,
    CASE WHEN v_product.tracking_mode = 'BATCH_QUANTITY' THEN v_new_id ELSE v_carton_id END,
    'INITIAL_STOCK', p_quantity, v_valuation, 'BARCODE_BATCH',
    COALESCE(v_carton_id, v_new_id), auth.uid(),
    jsonb_build_object('batch_id', v_batch_clean, 'province_code', v_prov_code)
  );

  RETURN jsonb_build_object(
    'status', 'CREATED',
    'batch_id', v_batch_clean,
    'product_id', p_product_id,
    'tracking_mode', v_product.tracking_mode,
    'total_units', p_quantity,
    'master_carton_id', v_carton_id,
    'master_carton_barcode', v_carton_barcode,
    'barcodes', v_generated_barcodes
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- RPC 2: dispatch_shipment
-- Atomically creates dispatch manifest, transitions barcodes/master cartons
-- to IN_TRANSIT, appends DISPATCH_OUT ledger events, and posts financial exposure.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.dispatch_shipment(
  p_idempotency_key TEXT,
  p_from_org_id UUID,
  p_to_org_id UUID,
  p_barcodes JSONB,
  p_transporter_name TEXT DEFAULT NULL,
  p_vehicle_number TEXT DEFAULT NULL,
  p_driver_name TEXT DEFAULT NULL,
  p_driver_phone TEXT DEFAULT NULL,
  p_waybill_number TEXT DEFAULT NULL,
  p_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_role public.user_role;
  v_existing_manifest public.dispatch_manifests%ROWTYPE;
  v_from_org public.organizations%ROWTYPE;
  v_to_org public.organizations%ROWTYPE;
  v_manifest_id UUID;
  v_manifest_number TEXT;
  v_elem JSONB;
  v_scanned_code TEXT;
  v_requested_qty INTEGER;
  v_scanned_row public.barcode_registry%ROWTYPE;
  v_unit_row public.barcode_registry%ROWTYPE;
  v_child_cursor CURSOR (c_pack_id UUID) FOR
    SELECT * FROM public.barcode_registry
    WHERE parent_pack_barcode_id = c_pack_id
      AND current_holder_org_id = p_from_org_id
      AND status IN ('IN_SHOWROOM', 'GENERATED', 'RETURNED')
    FOR UPDATE;
  v_unit_price NUMERIC(14,2);
  v_tier public.price_tier;
  v_dispatch_qty INTEGER;
  v_target_barcode_id UUID;
  v_split_unit_id TEXT;
  v_split_raw TEXT;
  v_split_hmac CHAR(4);
  v_split_barcode TEXT;
  v_split_qr TEXT;
  v_split_count INTEGER;
  v_total_items INTEGER := 0;
  v_total_value NUMERIC(14,2) := 0.00;
  v_processed_ids UUID[] := ARRAY[]::UUID[];
BEGIN
  IF auth.uid() IS NOT NULL THEN
    v_role := public.auth_role();
    IF v_role NOT IN ('SUPER_ADMIN', 'SHOWROOM_ADMIN', 'DISPATCH_OFFICER') THEN
      RAISE EXCEPTION 'Unauthorized: only Showroom HQ admins or dispatch officers can dispatch shipments.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  IF p_idempotency_key IS NULL OR TRIM(p_idempotency_key) = '' THEN
    RAISE EXCEPTION 'idempotency_key is required for dispatch_shipment.';
  END IF;

  SELECT * INTO v_existing_manifest
  FROM public.dispatch_manifests
  WHERE idempotency_key = p_idempotency_key;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'status', 'DUPLICATE_IGNORED',
      'manifest_id', v_existing_manifest.id,
      'manifest_number', v_existing_manifest.manifest_number,
      'total_items_count', v_existing_manifest.total_items_count,
      'total_dispatched_value', v_existing_manifest.total_dispatched_value
    );
  END IF;

  IF jsonb_typeof(p_barcodes) <> 'array' OR jsonb_array_length(p_barcodes) = 0 THEN
    RAISE EXCEPTION 'At least one barcode must be provided to dispatch a shipment.';
  END IF;

  SELECT * INTO v_from_org FROM public.organizations WHERE id = p_from_org_id AND deleted_at IS NULL;
  SELECT * INTO v_to_org FROM public.organizations WHERE id = p_to_org_id AND deleted_at IS NULL AND is_active = true;

  IF v_from_org.id IS NULL OR v_to_org.id IS NULL THEN
    RAISE EXCEPTION 'Invalid origin or destination organization.';
  END IF;

  v_manifest_number := 'MNF-' || to_char(now(), 'YYYYMMDD') || '-' || UPPER(SUBSTRING(gen_random_uuid()::text FROM 1 FOR 6));

  INSERT INTO public.dispatch_manifests (
    manifest_number, from_org_id, to_org_id, target_province_id,
    settlement_mode, status, transporter_name, vehicle_number,
    driver_name, driver_phone, waybill_number, dispatched_by,
    dispatched_at, notes, idempotency_key
  ) VALUES (
    v_manifest_number, p_from_org_id, p_to_org_id, v_to_org.province_id,
    v_to_org.settlement_mode, 'IN_TRANSIT', p_transporter_name, p_vehicle_number,
    p_driver_name, p_driver_phone, p_waybill_number, auth.uid(),
    now(), p_notes, p_idempotency_key
  )
  RETURNING id INTO v_manifest_id;

  v_tier := COALESCE(v_to_org.default_price_tier, 'WHOLESALE');

  FOR v_elem IN SELECT * FROM jsonb_array_elements(p_barcodes) LOOP
    v_scanned_code := TRIM(v_elem->>'barcode');
    v_requested_qty := NULLIF((v_elem->>'quantity')::integer, 0);

    SELECT * INTO v_scanned_row
    FROM public.barcode_registry
    WHERE barcode_string = v_scanned_code
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Barcode % does not exist in registry.', v_scanned_code;
    END IF;

    IF v_scanned_row.current_holder_org_id <> p_from_org_id THEN
      RAISE EXCEPTION 'Barcode % is currently held by another organization, not origin %.', v_scanned_code, p_from_org_id;
    END IF;

    IF v_scanned_row.status NOT IN ('IN_SHOWROOM', 'GENERATED', 'RETURNED') THEN
      RAISE EXCEPTION 'Barcode % is not dispatchable (current status: %).', v_scanned_code, v_scanned_row.status;
    END IF;

    IF v_scanned_row.barcode_type = 'MASTER_CARTON' THEN
      UPDATE public.barcode_registry
      SET status = 'IN_TRANSIT',
          current_holder_org_id = p_to_org_id,
          current_manifest_id = v_manifest_id
      WHERE id = v_scanned_row.id;

      FOR v_unit_row IN v_child_cursor(v_scanned_row.id) LOOP
        IF v_unit_row.id = ANY(v_processed_ids) THEN
          CONTINUE;
        END IF;
        v_processed_ids := array_append(v_processed_ids, v_unit_row.id);

        v_dispatch_qty := v_unit_row.remaining_quantity;

        SELECT unit_price INTO v_unit_price
        FROM public.product_price_tiers
        WHERE product_id = v_unit_row.product_id AND tier = v_tier AND is_active = true
        LIMIT 1;

        IF v_unit_price IS NULL THEN
          SELECT unit_price INTO v_unit_price
          FROM public.product_price_tiers
          WHERE product_id = v_unit_row.product_id AND tier = 'WHOLESALE' AND is_active = true
          LIMIT 1;
        END IF;
        v_unit_price := COALESCE(v_unit_price, 0.00);

        UPDATE public.barcode_registry
        SET status = 'IN_TRANSIT',
            current_holder_org_id = p_to_org_id,
            current_manifest_id = v_manifest_id
        WHERE id = v_unit_row.id;

        INSERT INTO public.dispatch_manifest_items (
          manifest_id, barcode_id, pack_barcode_id, product_id,
          price_tier_applied, unit_price, dispatched_qty, status
        ) VALUES (
          v_manifest_id, v_unit_row.id, v_scanned_row.id, v_unit_row.product_id,
          v_tier, v_unit_price, v_dispatch_qty, 'DISPATCHED'
        );

        INSERT INTO public.inventory_ledger_events (
          idempotency_key, org_id, counterparty_org_id, product_id, barcode_id,
          event_type, quantity_delta, unit_valuation, reference_type, reference_id,
          performed_by, metadata
        ) VALUES (
          p_idempotency_key || '-OUT-' || v_unit_row.id::text,
          p_from_org_id, p_to_org_id, v_unit_row.product_id, v_unit_row.id,
          'DISPATCH_OUT', -v_dispatch_qty, v_unit_price,
          'DISPATCH_MANIFEST', v_manifest_id, auth.uid(),
          jsonb_build_object('manifest_number', v_manifest_number, 'pack_barcode_id', v_scanned_row.id)
        );

        v_total_items := v_total_items + v_dispatch_qty;
        v_total_value := v_total_value + (v_dispatch_qty * v_unit_price);
      END LOOP;
    ELSE
      IF v_scanned_row.id = ANY(v_processed_ids) THEN
        CONTINUE;
      END IF;
      v_processed_ids := array_append(v_processed_ids, v_scanned_row.id);

      IF v_scanned_row.tracking_mode = 'SERIALIZED' THEN
        v_dispatch_qty := 1;
        IF v_requested_qty IS NOT NULL AND v_requested_qty <> 1 THEN
          RAISE EXCEPTION 'Serialized barcode % must be dispatched with quantity 1.', v_scanned_code;
        END IF;
      ELSE
        v_dispatch_qty := COALESCE(v_requested_qty, v_scanned_row.remaining_quantity);
        IF v_dispatch_qty <= 0 OR v_dispatch_qty > v_scanned_row.remaining_quantity THEN
          RAISE EXCEPTION 'Requested qty % exceeds remaining qty % for batch barcode %.',
            v_dispatch_qty, v_scanned_row.remaining_quantity, v_scanned_code;
        END IF;
      END IF;

      SELECT unit_price INTO v_unit_price
      FROM public.product_price_tiers
      WHERE product_id = v_scanned_row.product_id AND tier = v_tier AND is_active = true
      LIMIT 1;

      IF v_unit_price IS NULL THEN
        SELECT unit_price INTO v_unit_price
        FROM public.product_price_tiers
        WHERE product_id = v_scanned_row.product_id AND tier = 'WHOLESALE' AND is_active = true
        LIMIT 1;
      END IF;
      v_unit_price := COALESCE(v_unit_price, 0.00);

      -- Handle partial lot dispatch cleanly by splitting out a transit lot barcode
      IF v_scanned_row.tracking_mode = 'BATCH_QUANTITY' AND v_dispatch_qty < v_scanned_row.remaining_quantity THEN
        UPDATE public.barcode_registry
        SET remaining_quantity = remaining_quantity - v_dispatch_qty
        WHERE id = v_scanned_row.id;

        SELECT COUNT(*) INTO v_split_count
        FROM public.barcode_registry
        WHERE batch_id = v_scanned_row.batch_id
          AND sku_code = v_scanned_row.sku_code
          AND unit_or_lot_id LIKE (v_scanned_row.unit_or_lot_id || 'D%');

        v_split_unit_id := v_scanned_row.unit_or_lot_id || 'D' || (v_split_count + 1)::text;
        v_split_raw := format('SRA-%s-%s-%s-%s', v_scanned_row.province_code, v_scanned_row.batch_id, v_scanned_row.sku_code, v_split_unit_id);
        v_split_hmac := public.compute_barcode_hmac(v_split_raw);
        v_split_barcode := v_split_raw || '-' || v_split_hmac;
        v_split_qr := jsonb_build_object(
          'v', 1, 'type', 'BATCH_LOT', 'b', v_split_barcode,
          'sku', v_scanned_row.sku_code, 'batch', v_scanned_row.batch_id,
          'qty', v_dispatch_qty, 'split_from', v_scanned_code
        )::text;

        INSERT INTO public.barcode_registry (
          barcode_string, qr_signed_payload, barcode_type, tracking_mode, product_id,
          province_code, batch_id, sku_code, unit_or_lot_id, hmac_checksum,
          initial_quantity, remaining_quantity, status, current_holder_org_id,
          current_manifest_id, manufactured_at, expires_at, created_by
        ) VALUES (
          v_split_barcode, v_split_qr, 'BATCH_LOT', 'BATCH_QUANTITY', v_scanned_row.product_id,
          v_scanned_row.province_code, v_scanned_row.batch_id, v_scanned_row.sku_code,
          v_split_unit_id, v_split_hmac, v_dispatch_qty, v_dispatch_qty,
          'IN_TRANSIT', p_to_org_id, v_manifest_id,
          v_scanned_row.manufactured_at, v_scanned_row.expires_at, auth.uid()
        )
        RETURNING id INTO v_target_barcode_id;
      ELSE
        v_target_barcode_id := v_scanned_row.id;
        UPDATE public.barcode_registry
        SET status = 'IN_TRANSIT',
            current_holder_org_id = p_to_org_id,
            current_manifest_id = v_manifest_id
        WHERE id = v_target_barcode_id;
      END IF;

      INSERT INTO public.dispatch_manifest_items (
        manifest_id, barcode_id, pack_barcode_id, product_id,
        price_tier_applied, unit_price, dispatched_qty, status
      ) VALUES (
        v_manifest_id, v_target_barcode_id, v_scanned_row.parent_pack_barcode_id,
        v_scanned_row.product_id, v_tier, v_unit_price, v_dispatch_qty, 'DISPATCHED'
      );

      INSERT INTO public.inventory_ledger_events (
        idempotency_key, org_id, counterparty_org_id, product_id, barcode_id,
        event_type, quantity_delta, unit_valuation, reference_type, reference_id,
        performed_by, metadata
      ) VALUES (
        p_idempotency_key || '-OUT-' || v_target_barcode_id::text,
        p_from_org_id, p_to_org_id, v_scanned_row.product_id, v_target_barcode_id,
        'DISPATCH_OUT', -v_dispatch_qty, v_unit_price,
        'DISPATCH_MANIFEST', v_manifest_id, auth.uid(),
        jsonb_build_object('manifest_number', v_manifest_number)
      );

      v_total_items := v_total_items + v_dispatch_qty;
      v_total_value := v_total_value + (v_dispatch_qty * v_unit_price);
    END IF;
  END LOOP;

  IF v_total_items = 0 THEN
    RAISE EXCEPTION 'No dispatchable items resolved from provided barcodes.';
  END IF;

  UPDATE public.dispatch_manifests
  SET total_items_count = v_total_items,
      total_dispatched_value = v_total_value
  WHERE id = v_manifest_id;

  -- Post dispatch exposure to financial ledger
  INSERT INTO public.financial_settlements_ledger (
    idempotency_key, shop_org_id, counterparty_org_id, entry_type,
    dispatched_value_delta, unsold_inventory_value_delta, payable_debit_delta,
    reference_type, reference_id, description, recorded_by
  ) VALUES (
    p_idempotency_key || '-FIN-EXP',
    p_to_org_id, p_from_org_id, 'DISPATCH_EXPOSURE_DEBIT',
    v_total_value, v_total_value, 0.00,
    'DISPATCH_MANIFEST', v_manifest_id,
    format('Dispatched manifest %s (%s units)', v_manifest_number, v_total_items),
    auth.uid()
  );

  -- For CREDIT_WHOLESALE shops, payable liability accrues immediately on dispatch
  IF v_to_org.settlement_mode = 'CREDIT_WHOLESALE' THEN
    INSERT INTO public.financial_settlements_ledger (
      idempotency_key, shop_org_id, counterparty_org_id, entry_type,
      payable_debit_delta, reference_type, reference_id, description, recorded_by
    ) VALUES (
      p_idempotency_key || '-FIN-INV',
      p_to_org_id, p_from_org_id, 'CREDIT_WHOLESALE_INVOICE_DEBIT',
      v_total_value, 'DISPATCH_MANIFEST', v_manifest_id,
      format('Credit wholesale invoice for manifest %s', v_manifest_number),
      auth.uid()
    );
  END IF;

  RETURN jsonb_build_object(
    'status', 'DISPATCHED',
    'manifest_id', v_manifest_id,
    'manifest_number', v_manifest_number,
    'total_items_count', v_total_items,
    'total_dispatched_value', v_total_value,
    'settlement_mode', v_to_org.settlement_mode
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- RPC 3: receive_shipment
-- Handles full, partial, Master Carton, damaged, and short-received items
-- with ledger events and financial discrepancy credits.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.receive_shipment(
  p_idempotency_key TEXT,
  p_manifest_id UUID,
  p_items JSONB,
  p_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_role public.user_role;
  v_manifest public.dispatch_manifests%ROWTYPE;
  v_to_org public.organizations%ROWTYPE;
  v_elem JSONB;
  v_scanned_code TEXT;
  v_barcode public.barcode_registry%ROWTYPE;
  v_item public.dispatch_manifest_items%ROWTYPE;
  v_rec_qty INTEGER;
  v_dmg_qty INTEGER;
  v_sht_qty INTEGER;
  v_remaining_pending INTEGER;
  v_new_barcode_status public.barcode_status;
  v_item_status public.manifest_item_status;
  v_total_received_delta NUMERIC(14,2) := 0.00;
  v_total_damaged_delta NUMERIC(14,2) := 0.00;
  v_credit_adjustment NUMERIC(14,2) := 0.00;
  v_pending_count INTEGER;
  v_disputed_count INTEGER;
  v_new_manifest_status public.manifest_status;
  v_notes TEXT;
  v_pack_item RECORD;
BEGIN
  SELECT * INTO v_manifest
  FROM public.dispatch_manifests
  WHERE id = p_manifest_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Manifest % not found.', p_manifest_id;
  END IF;

  IF auth.uid() IS NOT NULL THEN
    v_role := public.auth_role();
    IF v_role IN ('SHOPKEEPER', 'SUB_DEALER') AND v_manifest.to_org_id <> public.auth_org_id() THEN
      RAISE EXCEPTION 'Unauthorized: cannot receive manifest belonging to another shop.'
        USING ERRCODE = '42501';
    ELSIF v_role = 'PROVINCE_MANAGER' AND v_manifest.target_province_id <> public.auth_province_id() THEN
      RAISE EXCEPTION 'Unauthorized: manifest belongs to a different province.'
        USING ERRCODE = '42501';
    ELSIF v_role NOT IN ('SUPER_ADMIN', 'SHOWROOM_ADMIN', 'DISPATCH_OFFICER', 'PROVINCE_MANAGER', 'SHOPKEEPER', 'SUB_DEALER') THEN
      RAISE EXCEPTION 'Unauthorized role for receiving shipments.' USING ERRCODE = '42501';
    END IF;
  END IF;

  IF v_manifest.status IN ('RECEIVED', 'CANCELLED') THEN
    RETURN jsonb_build_object(
      'status', 'ALREADY_CLOSED',
      'manifest_id', v_manifest.id,
      'manifest_status', v_manifest.status
    );
  END IF;

  SELECT * INTO v_to_org FROM public.organizations WHERE id = v_manifest.to_org_id;

  FOR v_elem IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_scanned_code := TRIM(v_elem->>'barcode');
    v_notes := NULLIF(TRIM(v_elem->>'discrepancy_notes'), '');

    SELECT * INTO v_barcode
    FROM public.barcode_registry
    WHERE barcode_string = v_scanned_code
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Scanned barcode % not found.', v_scanned_code;
    END IF;

    -- Expand Master Carton scan into all pending items inside that carton
    IF v_barcode.barcode_type = 'MASTER_CARTON' THEN
      FOR v_pack_item IN
        SELECT dmi.*
        FROM public.dispatch_manifest_items dmi
        WHERE dmi.manifest_id = p_manifest_id
          AND dmi.pack_barcode_id = v_barcode.id
          AND dmi.status = 'DISPATCHED'
        FOR UPDATE
      LOOP
        v_rec_qty := v_pack_item.dispatched_qty - v_pack_item.received_qty - v_pack_item.damaged_qty - v_pack_item.short_qty;
        IF v_rec_qty <= 0 THEN
          CONTINUE;
        END IF;

        v_new_barcode_status := CASE WHEN v_to_org.org_type = 'SUB_DEALER' THEN 'AT_SUB_DEALER'::public.barcode_status ELSE 'AT_SHOPKEEPER'::public.barcode_status END;

        UPDATE public.barcode_registry
        SET status = v_new_barcode_status,
            current_holder_org_id = v_manifest.to_org_id
        WHERE id = v_pack_item.barcode_id;

        UPDATE public.dispatch_manifest_items
        SET received_qty = received_qty + v_rec_qty,
            status = 'RECEIVED',
            received_scan_at = now()
        WHERE id = v_pack_item.id;

        INSERT INTO public.inventory_ledger_events (
          idempotency_key, org_id, counterparty_org_id, product_id, barcode_id,
          event_type, quantity_delta, unit_valuation, reference_type, reference_id,
          performed_by, metadata
        ) VALUES (
          p_idempotency_key || '-REC-' || v_pack_item.barcode_id::text,
          v_manifest.to_org_id, v_manifest.from_org_id, v_pack_item.product_id, v_pack_item.barcode_id,
          'RECEIVE_IN', v_rec_qty, v_pack_item.unit_price,
          'DISPATCH_MANIFEST', p_manifest_id, auth.uid(),
          jsonb_build_object('manifest_number', v_manifest.manifest_number, 'via_pack', v_scanned_code)
        )
        ON CONFLICT (idempotency_key) DO NOTHING;

        v_total_received_delta := v_total_received_delta + (v_rec_qty * v_pack_item.unit_price);
      END LOOP;

      UPDATE public.barcode_registry
      SET status = CASE WHEN v_to_org.org_type = 'SUB_DEALER' THEN 'AT_SUB_DEALER'::public.barcode_status ELSE 'AT_SHOPKEEPER'::public.barcode_status END,
          current_holder_org_id = v_manifest.to_org_id
      WHERE id = v_barcode.id;

      CONTINUE;
    END IF;

    SELECT * INTO v_item
    FROM public.dispatch_manifest_items
    WHERE manifest_id = p_manifest_id AND barcode_id = v_barcode.id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Barcode % is not part of manifest %.', v_scanned_code, v_manifest.manifest_number;
    END IF;

    v_remaining_pending := v_item.dispatched_qty - v_item.received_qty - v_item.damaged_qty - v_item.short_qty;
    IF v_remaining_pending <= 0 THEN
      CONTINUE;
    END IF;

    v_rec_qty := COALESCE((v_elem->>'received_qty')::integer, v_remaining_pending);
    v_dmg_qty := COALESCE((v_elem->>'damaged_qty')::integer, 0);
    v_sht_qty := COALESCE((v_elem->>'short_qty')::integer, 0);

    IF v_rec_qty < 0 OR v_dmg_qty < 0 OR v_sht_qty < 0 OR (v_rec_qty + v_dmg_qty + v_sht_qty) > v_remaining_pending THEN
      RAISE EXCEPTION 'Invalid receive/damage/short quantities for barcode % (pending: %).',
        v_scanned_code, v_remaining_pending;
    END IF;

    IF v_rec_qty > 0 THEN
      v_new_barcode_status := CASE WHEN v_to_org.org_type = 'SUB_DEALER' THEN 'AT_SUB_DEALER'::public.barcode_status ELSE 'AT_SHOPKEEPER'::public.barcode_status END;
      UPDATE public.barcode_registry
      SET status = v_new_barcode_status,
          current_holder_org_id = v_manifest.to_org_id,
          remaining_quantity = CASE WHEN v_item.received_qty = 0 THEN v_rec_qty ELSE remaining_quantity + v_rec_qty END
      WHERE id = v_barcode.id;

      INSERT INTO public.inventory_ledger_events (
        idempotency_key, org_id, counterparty_org_id, product_id, barcode_id,
        event_type, quantity_delta, unit_valuation, reference_type, reference_id,
        performed_by, metadata
      ) VALUES (
        p_idempotency_key || '-REC-' || v_barcode.id::text,
        v_manifest.to_org_id, v_manifest.from_org_id, v_item.product_id, v_barcode.id,
        'RECEIVE_IN', v_rec_qty, v_item.unit_price,
        'DISPATCH_MANIFEST', p_manifest_id, auth.uid(),
        jsonb_build_object('manifest_number', v_manifest.manifest_number)
      )
      ON CONFLICT (idempotency_key) DO NOTHING;

      v_total_received_delta := v_total_received_delta + (v_rec_qty * v_item.unit_price);
    END IF;

    IF v_dmg_qty > 0 THEN
      IF v_rec_qty = 0 AND v_sht_qty = 0 THEN
        UPDATE public.barcode_registry
        SET status = 'DAMAGED',
            current_holder_org_id = v_manifest.to_org_id,
            remaining_quantity = 0
        WHERE id = v_barcode.id;
      END IF;

      INSERT INTO public.inventory_ledger_events (
        idempotency_key, org_id, counterparty_org_id, product_id, barcode_id,
        event_type, quantity_delta, unit_valuation, reference_type, reference_id,
        performed_by, metadata
      ) VALUES (
        p_idempotency_key || '-DMG-' || v_barcode.id::text,
        v_manifest.to_org_id, v_manifest.from_org_id, v_item.product_id, v_barcode.id,
        'DAMAGE_QUARANTINE', -v_dmg_qty, v_item.unit_price,
        'DISPATCH_MANIFEST', p_manifest_id, auth.uid(),
        jsonb_build_object('source', 'IN_TRANSIT', 'notes', v_notes)
      )
      ON CONFLICT (idempotency_key) DO NOTHING;

      v_total_damaged_delta := v_total_damaged_delta + (v_dmg_qty * v_item.unit_price);
      v_credit_adjustment := v_credit_adjustment + (v_dmg_qty * v_item.unit_price);
    END IF;

    IF v_sht_qty > 0 THEN
      IF v_rec_qty = 0 AND v_dmg_qty = 0 THEN
        UPDATE public.barcode_registry
        SET status = 'DISPUTED_IN_TRANSIT',
            remaining_quantity = 0
        WHERE id = v_barcode.id;
      END IF;

      INSERT INTO public.inventory_ledger_events (
        idempotency_key, org_id, counterparty_org_id, product_id, barcode_id,
        event_type, quantity_delta, unit_valuation, reference_type, reference_id,
        performed_by, metadata
      ) VALUES (
        p_idempotency_key || '-SHT-' || v_barcode.id::text,
        v_manifest.to_org_id, v_manifest.from_org_id, v_item.product_id, v_barcode.id,
        'ADJUSTMENT', -v_sht_qty, v_item.unit_price,
        'DISPATCH_MANIFEST', p_manifest_id, auth.uid(),
        jsonb_build_object('source', 'IN_TRANSIT', 'reason', 'SHORT_RECEIVED', 'notes', v_notes)
      )
      ON CONFLICT (idempotency_key) DO NOTHING;

      v_total_damaged_delta := v_total_damaged_delta + (v_sht_qty * v_item.unit_price);
      v_credit_adjustment := v_credit_adjustment + (v_sht_qty * v_item.unit_price);
    END IF;

    v_item_status := CASE
      WHEN (v_item.damaged_qty + v_dmg_qty) > 0 THEN 'DAMAGED_IN_TRANSIT'::public.manifest_item_status
      WHEN (v_item.short_qty + v_sht_qty) > 0 THEN 'SHORT_RECEIVED'::public.manifest_item_status
      ELSE 'RECEIVED'::public.manifest_item_status
    END;

    UPDATE public.dispatch_manifest_items
    SET received_qty = received_qty + v_rec_qty,
        damaged_qty = damaged_qty + v_dmg_qty,
        short_qty = short_qty + v_sht_qty,
        status = v_item_status,
        received_scan_at = now(),
        discrepancy_notes = COALESCE(v_notes, discrepancy_notes)
    WHERE id = v_item.id;
  END LOOP;

  IF v_credit_adjustment > 0 THEN
    INSERT INTO public.financial_settlements_ledger (
      idempotency_key, shop_org_id, counterparty_org_id, entry_type,
      dispatched_value_delta, unsold_inventory_value_delta, payable_debit_delta,
      reference_type, reference_id, description, recorded_by
    ) VALUES (
      p_idempotency_key || '-DMG-CRED',
      v_manifest.to_org_id, v_manifest.from_org_id, 'DAMAGE_CLAIM_CREDIT',
      -v_credit_adjustment, -v_credit_adjustment,
      CASE WHEN v_manifest.settlement_mode = 'CREDIT_WHOLESALE' THEN -v_credit_adjustment ELSE 0.00 END,
      'DISPATCH_MANIFEST', p_manifest_id,
      format('Transit damage/shortage credit on manifest %s', v_manifest.manifest_number),
      auth.uid()
    )
    ON CONFLICT (idempotency_key) DO NOTHING;
  END IF;

  SELECT
    COUNT(*) FILTER (WHERE (dispatched_qty - received_qty - damaged_qty - short_qty) > 0),
    COUNT(*) FILTER (WHERE damaged_qty > 0 OR short_qty > 0)
  INTO v_pending_count, v_disputed_count
  FROM public.dispatch_manifest_items
  WHERE manifest_id = p_manifest_id;

  v_new_manifest_status := CASE
    WHEN v_pending_count > 0 THEN 'PARTIALLY_RECEIVED'::public.manifest_status
    WHEN v_disputed_count > 0 THEN 'DISPUTED'::public.manifest_status
    ELSE 'RECEIVED'::public.manifest_status
  END;

  UPDATE public.dispatch_manifests
  SET status = v_new_manifest_status,
      total_received_value = total_received_value + v_total_received_delta,
      total_damaged_value = total_damaged_value + v_total_damaged_delta,
      received_by = COALESCE(received_by, auth.uid()),
      received_at = CASE WHEN v_pending_count = 0 THEN now() ELSE received_at END,
      notes = COALESCE(p_notes, notes)
  WHERE id = p_manifest_id;

  RETURN jsonb_build_object(
    'status', v_new_manifest_status,
    'manifest_id', p_manifest_id,
    'manifest_number', v_manifest.manifest_number,
    'received_value_added', v_total_received_delta,
    'damaged_short_value', v_total_damaged_delta,
    'pending_items_remaining', v_pending_count
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- RPC 4: process_offline_sales_batch
-- Replays offline IndexedDB sales & sub-dealer allocations in chronological
-- sold_at_device order with idempotency and auto-receive-on-sale protection.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.process_offline_sales_batch(
  p_seller_org_id UUID,
  p_sales JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_role public.user_role;
  v_seller_org public.organizations%ROWTYPE;
  v_hq_org_id UUID;
  v_sale JSONB;
  v_existing_tx_id UUID;
  v_tx_id UUID;
  v_item JSONB;
  v_barcode public.barcode_registry%ROWTYPE;
  v_qty INTEGER;
  v_base_price NUMERIC(14,2);
  v_sold_price NUMERIC(14,2);
  v_disc_unit NUMERIC(14,2);
  v_settlement_cost NUMERIC(14,2);
  v_line_total NUMERIC(14,2);
  v_tx_subtotal NUMERIC(14,2);
  v_tx_settlement_total NUMERIC(14,2);
  v_is_sub_alloc BOOLEAN;
  v_sale_tier public.price_tier;
  v_buyer_org_id UUID;
  v_auto_received BOOLEAN;
  v_open_manifest_item public.dispatch_manifest_items%ROWTYPE;
  v_open_manifest public.dispatch_manifests%ROWTYPE;
  v_pending_cnt INTEGER;
  v_counterparty_id UUID;
  v_processed_count INTEGER := 0;
  v_duplicate_count INTEGER := 0;
  v_failed_count INTEGER := 0;
  v_results JSONB := '[]'::jsonb;
  v_idem_key TEXT;
  v_inv_event public.inventory_event_type;
  v_target_barcode_id UUID;
  v_split_unit_id TEXT;
  v_split_raw TEXT;
  v_split_hmac CHAR(4);
  v_split_barcode TEXT;
  v_split_qr TEXT;
  v_split_count INTEGER;
  v_buyer_org public.organizations%ROWTYPE;
BEGIN
  IF auth.uid() IS NOT NULL THEN
    v_role := public.auth_role();
    IF v_role NOT IN ('SUPER_ADMIN', 'SHOWROOM_ADMIN') THEN
      IF v_role NOT IN ('SHOPKEEPER', 'SUB_DEALER') OR p_seller_org_id <> public.auth_org_id() THEN
        RAISE EXCEPTION 'Unauthorized: cannot sync sales for another organization.'
          USING ERRCODE = '42501';
      END IF;
    END IF;
  END IF;

  SELECT * INTO v_seller_org
  FROM public.organizations
  WHERE id = p_seller_org_id AND deleted_at IS NULL AND is_active = true;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Seller organization % not found or inactive.', p_seller_org_id;
  END IF;

  SELECT id INTO v_hq_org_id
  FROM public.organizations
  WHERE org_type = 'SHOWROOM_HQ' AND deleted_at IS NULL
  ORDER BY created_at ASC
  LIMIT 1;

  v_counterparty_id := COALESCE(v_seller_org.parent_org_id, v_hq_org_id, p_seller_org_id);

  FOR v_sale IN
    SELECT elem
    FROM jsonb_array_elements(p_sales) AS elem
    ORDER BY (elem->>'sold_at_device')::timestamptz ASC
  LOOP
    v_idem_key := v_sale->>'idempotency_key';

    SELECT id INTO v_existing_tx_id
    FROM public.sales_transactions
    WHERE idempotency_key = v_idem_key;

    IF FOUND THEN
      v_duplicate_count := v_duplicate_count + 1;
      v_results := v_results || jsonb_build_array(jsonb_build_object(
        'idempotency_key', v_idem_key,
        'status', 'DUPLICATE_IGNORED',
        'transaction_id', v_existing_tx_id
      ));
      CONTINUE;
    END IF;

    BEGIN
      v_is_sub_alloc := COALESCE((v_sale->>'is_sub_dealer_allocation')::boolean, false);
      v_sale_tier := (v_sale->>'sale_tier')::public.price_tier;
      v_buyer_org_id := NULLIF(v_sale->>'buyer_org_id', '')::UUID;
      v_tx_subtotal := 0.00;
      v_tx_settlement_total := 0.00;

      INSERT INTO public.sales_transactions (
        idempotency_key, invoice_number, seller_org_id, buyer_org_id,
        buyer_name, buyer_phone, buyer_pan_vat, sale_tier,
        is_sub_dealer_allocation, subtotal_amount, discount_amount,
        tax_amount, total_amount, showroom_settlement_total,
        payment_method, amount_paid_at_pos, sold_by, sold_at_device,
        synced_at_server, device_id, offline_batch_id, notes
      ) VALUES (
        v_idem_key,
        COALESCE(NULLIF(v_sale->>'invoice_number', ''), 'POS-' || UPPER(SUBSTRING(gen_random_uuid()::text FROM 1 FOR 8))),
        p_seller_org_id,
        v_buyer_org_id,
        v_sale->>'buyer_name',
        v_sale->>'buyer_phone',
        v_sale->>'buyer_pan_vat',
        v_sale_tier,
        v_is_sub_alloc,
        0.00,
        COALESCE((v_sale->>'discount_amount')::numeric(14,2), 0.00),
        COALESCE((v_sale->>'tax_amount')::numeric(14,2), 0.00),
        0.00,
        0.00,
        COALESCE((v_sale->>'payment_method')::public.payment_method, 'CASH'),
        COALESCE((v_sale->>'amount_paid_at_pos')::numeric(14,2), 0.00),
        auth.uid(),
        (v_sale->>'sold_at_device')::timestamptz,
        now(),
        v_sale->>'device_id',
        v_sale->>'offline_batch_id',
        v_sale->>'notes'
      )
      RETURNING id INTO v_tx_id;

      FOR v_item IN SELECT * FROM jsonb_array_elements(v_sale->'items') LOOP
        v_qty := COALESCE((v_item->>'quantity')::integer, 1);
        v_auto_received := false;

        SELECT * INTO v_barcode
        FROM public.barcode_registry
        WHERE barcode_string = TRIM(v_item->>'barcode')
        FOR UPDATE;

        IF NOT FOUND THEN
          RAISE EXCEPTION 'Barcode % not found.', v_item->>'barcode';
        END IF;

        IF v_barcode.barcode_type = 'MASTER_CARTON' THEN
          RAISE EXCEPTION 'Cannot sell Master Carton % directly at POS; scan unit or lot barcodes inside.', v_barcode.barcode_string;
        END IF;

        -- Auto-Receive-on-Sale Guard: handle items sold offline before manifest closed
        IF v_barcode.status = 'IN_TRANSIT' AND v_barcode.current_holder_org_id = p_seller_org_id THEN
          SELECT dmi.* INTO v_open_manifest_item
          FROM public.dispatch_manifest_items dmi
          JOIN public.dispatch_manifests dm ON dm.id = dmi.manifest_id
          WHERE dmi.barcode_id = v_barcode.id
            AND dm.to_org_id = p_seller_org_id
            AND dmi.status = 'DISPATCHED'
          ORDER BY dm.created_at DESC
          LIMIT 1
          FOR UPDATE OF dmi;

          IF FOUND THEN
            SELECT * INTO v_open_manifest FROM public.dispatch_manifests WHERE id = v_open_manifest_item.manifest_id FOR UPDATE;

            UPDATE public.barcode_registry
            SET status = CASE WHEN v_seller_org.org_type = 'SUB_DEALER' THEN 'AT_SUB_DEALER'::public.barcode_status ELSE 'AT_SHOPKEEPER'::public.barcode_status END
            WHERE id = v_barcode.id;

            UPDATE public.dispatch_manifest_items
            SET received_qty = dispatched_qty,
                status = 'AUTO_RECEIVED_ON_SALE',
                received_scan_at = (v_sale->>'sold_at_device')::timestamptz
            WHERE id = v_open_manifest_item.id;

            INSERT INTO public.inventory_ledger_events (
              idempotency_key, org_id, counterparty_org_id, product_id, barcode_id,
              event_type, quantity_delta, unit_valuation, reference_type, reference_id,
              device_timestamp, performed_by, metadata
            ) VALUES (
              v_idem_key || '-AUTOREC-' || v_barcode.id::text,
              p_seller_org_id, v_open_manifest.from_org_id, v_barcode.product_id, v_barcode.id,
              'AUTO_RECEIVE_ON_SALE', v_open_manifest_item.dispatched_qty, v_open_manifest_item.unit_price,
              'DISPATCH_MANIFEST', v_open_manifest.id, auth.uid(),
              jsonb_build_object('manifest_number', v_open_manifest.manifest_number)
            );

            SELECT COUNT(*) INTO v_pending_cnt
            FROM public.dispatch_manifest_items
            WHERE manifest_id = v_open_manifest.id AND status = 'DISPATCHED';

            UPDATE public.dispatch_manifests
            SET total_received_value = total_received_value + (v_open_manifest_item.dispatched_qty * v_open_manifest_item.unit_price),
                status = CASE WHEN v_pending_cnt = 0 THEN 'RECEIVED'::public.manifest_status ELSE 'PARTIALLY_RECEIVED'::public.manifest_status END,
                received_at = CASE WHEN v_pending_cnt = 0 THEN now() ELSE received_at END
            WHERE id = v_open_manifest.id;

            v_auto_received := true;
            SELECT * INTO v_barcode FROM public.barcode_registry WHERE id = v_barcode.id;
          END IF;
        END IF;

        IF v_barcode.current_holder_org_id <> p_seller_org_id THEN
          RAISE EXCEPTION 'Barcode % is not held by seller org %.', v_barcode.barcode_string, p_seller_org_id;
        END IF;

        IF v_barcode.status NOT IN ('AT_SHOPKEEPER', 'AT_SUB_DEALER') THEN
          RAISE EXCEPTION 'Barcode % is not sellable (status: %).', v_barcode.barcode_string, v_barcode.status;
        END IF;

        IF v_barcode.remaining_quantity < v_qty THEN
          RAISE EXCEPTION 'Insufficient quantity on barcode % (remaining: %, sold: %).',
            v_barcode.barcode_string, v_barcode.remaining_quantity, v_qty;
        END IF;

        SELECT unit_price INTO v_base_price
        FROM public.product_price_tiers
        WHERE product_id = v_barcode.product_id AND tier = v_sale_tier AND is_active = true
        LIMIT 1;
        v_base_price := COALESCE(v_base_price, 0.00);

        v_sold_price := COALESCE((v_item->>'sold_unit_price')::numeric(14,2), v_base_price);
        v_disc_unit := COALESCE((v_item->>'discount_per_unit')::numeric(14,2), 0.00);
        v_line_total := GREATEST(0.00, (v_sold_price - v_disc_unit) * v_qty);

        -- Determine settlement unit cost from manifest dispatch OR parent sub-allocation
        SELECT dmi.unit_price, dm.from_org_id
        INTO v_settlement_cost, v_counterparty_id
        FROM public.dispatch_manifest_items dmi
        JOIN public.dispatch_manifests dm ON dm.id = dmi.manifest_id
        WHERE dmi.barcode_id = v_barcode.id AND dm.to_org_id = p_seller_org_id
        ORDER BY dmi.created_at DESC
        LIMIT 1;

        IF v_settlement_cost IS NULL AND v_seller_org.org_type = 'SUB_DEALER' THEN
          SELECT sti.sold_unit_price, st.seller_org_id
          INTO v_settlement_cost, v_counterparty_id
          FROM public.sales_transaction_items sti
          JOIN public.sales_transactions st ON st.id = sti.transaction_id
          WHERE sti.barcode_id = v_barcode.id
            AND st.buyer_org_id = p_seller_org_id
            AND st.is_sub_dealer_allocation = true
          ORDER BY sti.created_at DESC
          LIMIT 1;
        END IF;

        IF v_settlement_cost IS NULL THEN
          SELECT unit_price INTO v_settlement_cost
          FROM public.product_price_tiers
          WHERE product_id = v_barcode.product_id AND tier = 'WHOLESALE' AND is_active = true
          LIMIT 1;
          v_settlement_cost := COALESCE(v_settlement_cost, v_sold_price);
          v_counterparty_id := COALESCE(v_seller_org.parent_org_id, v_hq_org_id, p_seller_org_id);
        END IF;

        -- Update barcode remaining quantity and lifecycle status (splitting lot on partial sub-dealer allocation)
        IF v_is_sub_alloc AND v_buyer_org_id IS NOT NULL AND v_barcode.tracking_mode = 'BATCH_QUANTITY' AND v_qty < v_barcode.remaining_quantity THEN
          UPDATE public.barcode_registry
          SET remaining_quantity = remaining_quantity - v_qty
          WHERE id = v_barcode.id;

          SELECT COUNT(*) INTO v_split_count
          FROM public.barcode_registry
          WHERE batch_id = v_barcode.batch_id
            AND sku_code = v_barcode.sku_code
            AND unit_or_lot_id LIKE (v_barcode.unit_or_lot_id || 'A%');

          v_split_unit_id := v_barcode.unit_or_lot_id || 'A' || (v_split_count + 1)::text;
          v_split_raw := format('SRA-%s-%s-%s-%s', v_barcode.province_code, v_barcode.batch_id, v_barcode.sku_code, v_split_unit_id);
          v_split_hmac := public.compute_barcode_hmac(v_split_raw);
          v_split_barcode := v_split_raw || '-' || v_split_hmac;
          v_split_qr := jsonb_build_object(
            'v', 1, 'type', 'BATCH_LOT', 'b', v_split_barcode,
            'sku', v_barcode.sku_code, 'batch', v_barcode.batch_id,
            'qty', v_qty, 'allocated_from', v_barcode.barcode_string
          )::text;

          INSERT INTO public.barcode_registry (
            barcode_string, qr_signed_payload, barcode_type, tracking_mode, product_id,
            province_code, batch_id, sku_code, unit_or_lot_id, hmac_checksum,
            initial_quantity, remaining_quantity, status, current_holder_org_id,
            manufactured_at, expires_at, created_by
          ) VALUES (
            v_split_barcode, v_split_qr, 'BATCH_LOT', 'BATCH_QUANTITY', v_barcode.product_id,
            v_barcode.province_code, v_barcode.batch_id, v_barcode.sku_code,
            v_split_unit_id, v_split_hmac, v_qty, v_qty,
            'AT_SUB_DEALER', v_buyer_org_id,
            v_barcode.manufactured_at, v_barcode.expires_at, auth.uid()
          )
          RETURNING id INTO v_target_barcode_id;
        ELSE
          v_target_barcode_id := v_barcode.id;
          UPDATE public.barcode_registry
          SET remaining_quantity = CASE
                WHEN (remaining_quantity - v_qty) = 0 AND v_is_sub_alloc AND v_buyer_org_id IS NOT NULL
                  THEN v_qty
                ELSE remaining_quantity - v_qty
              END,
              status = CASE
                WHEN (remaining_quantity - v_qty) = 0 AND v_is_sub_alloc AND v_buyer_org_id IS NOT NULL
                  THEN 'AT_SUB_DEALER'::public.barcode_status
                WHEN (remaining_quantity - v_qty) = 0
                  THEN 'SOLD'::public.barcode_status
                ELSE status
              END,
              current_holder_org_id = CASE
                WHEN (remaining_quantity - v_qty) = 0 AND v_is_sub_alloc AND v_buyer_org_id IS NOT NULL
                  THEN v_buyer_org_id
                ELSE current_holder_org_id
              END
          WHERE id = v_barcode.id;
        END IF;

        INSERT INTO public.sales_transaction_items (
          transaction_id, barcode_id, product_id, quantity,
          base_tier_price, sold_unit_price, discount_per_unit,
          line_total, showroom_settlement_unit_cost, auto_received_on_sale
        ) VALUES (
          v_tx_id, v_target_barcode_id, v_barcode.product_id, v_qty,
          v_base_price, v_sold_price, v_disc_unit,
          v_line_total, v_settlement_cost, v_auto_received
        );

        v_inv_event := CASE
          WHEN v_is_sub_alloc THEN 'SUB_ALLOCATION'::public.inventory_event_type
          WHEN v_sale_tier = 'WHOLESALE' THEN 'SALE_WHOLESALE'::public.inventory_event_type
          ELSE 'SALE_RETAIL'::public.inventory_event_type
        END;

        INSERT INTO public.inventory_ledger_events (
          idempotency_key, org_id, counterparty_org_id, product_id, barcode_id,
          event_type, quantity_delta, unit_valuation, reference_type, reference_id,
          device_timestamp, performed_by, metadata
        ) VALUES (
          v_idem_key || '-INV-' || v_target_barcode_id::text,
          p_seller_org_id, v_buyer_org_id, v_barcode.product_id, v_target_barcode_id,
          v_inv_event, -v_qty, v_settlement_cost,
          'SALE_TRANSACTION', v_tx_id, auth.uid(),
          jsonb_build_object('sale_tier', v_sale_tier, 'auto_received', v_auto_received)
        );

        IF v_is_sub_alloc AND v_buyer_org_id IS NOT NULL THEN
          INSERT INTO public.inventory_ledger_events (
            idempotency_key, org_id, counterparty_org_id, product_id, barcode_id,
            event_type, quantity_delta, unit_valuation, reference_type, reference_id,
            device_timestamp, performed_by, metadata
          ) VALUES (
            v_idem_key || '-SUBIN-' || v_target_barcode_id::text,
            v_buyer_org_id, p_seller_org_id, v_barcode.product_id, v_target_barcode_id,
            'SUB_RECEIVE_IN', v_qty, v_sold_price,
            'SALE_TRANSACTION', v_tx_id, auth.uid(),
            jsonb_build_object('allocated_from', p_seller_org_id)
          );
        END IF;

        v_tx_subtotal := v_tx_subtotal + v_line_total;
        v_tx_settlement_total := v_tx_settlement_total + (v_qty * v_settlement_cost);
      END LOOP;

      UPDATE public.sales_transactions
      SET subtotal_amount = v_tx_subtotal,
          total_amount = GREATEST(0.00, v_tx_subtotal - discount_amount + tax_amount),
          showroom_settlement_total = v_tx_settlement_total
      WHERE id = v_tx_id;

      -- Update Showroom Financial Liability Ledger (Realized Sales vs Unsold Exposure)
      IF v_counterparty_id <> p_seller_org_id AND v_tx_settlement_total > 0 THEN
        INSERT INTO public.financial_settlements_ledger (
          idempotency_key, shop_org_id, counterparty_org_id, entry_type,
          realized_sold_value_delta, unsold_inventory_value_delta, payable_debit_delta,
          reference_type, reference_id, description, recorded_by, occurred_at
        ) VALUES (
          v_idem_key || '-FIN-SALE',
          p_seller_org_id, v_counterparty_id,
          CASE WHEN v_is_sub_alloc THEN 'SUB_ALLOCATION_DEBIT'::public.financial_entry_type ELSE 'CONSIGNMENT_SALE_DEBIT'::public.financial_entry_type END,
          v_tx_settlement_total,
          -v_tx_settlement_total,
          CASE WHEN v_seller_org.settlement_mode = 'CREDIT_WHOLESALE' THEN 0.00 ELSE v_tx_settlement_total END,
          'SALE_TRANSACTION', v_tx_id,
          format('POS %s sale realization (%s)', v_sale_tier, COALESCE(v_sale->>'invoice_number', v_tx_id::text)),
          auth.uid(),
          (v_sale->>'sold_at_device')::timestamptz
        );
      END IF;

      -- Track Sub-Dealer payable to parent Shopkeeper if allocated to a registered Sub-Dealer org
      IF v_is_sub_alloc AND v_buyer_org_id IS NOT NULL AND v_tx_subtotal > 0 THEN
        SELECT * INTO v_buyer_org FROM public.organizations WHERE id = v_buyer_org_id;
        INSERT INTO public.financial_settlements_ledger (
          idempotency_key, shop_org_id, counterparty_org_id, entry_type,
          dispatched_value_delta, unsold_inventory_value_delta, payable_debit_delta,
          reference_type, reference_id, description, recorded_by, occurred_at
        ) VALUES (
          v_idem_key || '-FIN-SUB',
          v_buyer_org_id, p_seller_org_id, 'SUB_ALLOCATION_DEBIT',
          v_tx_subtotal, v_tx_subtotal,
          CASE WHEN v_buyer_org.settlement_mode = 'CREDIT_WHOLESALE' THEN v_tx_subtotal ELSE 0.00 END,
          'SALE_TRANSACTION', v_tx_id,
          format('Stock allocated from parent shopkeeper (%s)', v_seller_org.name),
          auth.uid(),
          (v_sale->>'sold_at_device')::timestamptz
        );
      END IF;

      v_processed_count := v_processed_count + 1;
      v_results := v_results || jsonb_build_array(jsonb_build_object(
        'idempotency_key', v_idem_key,
        'status', 'PROCESSED',
        'transaction_id', v_tx_id,
        'total_amount', GREATEST(0.00, v_tx_subtotal - COALESCE((v_sale->>'discount_amount')::numeric(14,2), 0.00) + COALESCE((v_sale->>'tax_amount')::numeric(14,2), 0.00)),
        'showroom_settlement_total', v_tx_settlement_total
      ));
    EXCEPTION WHEN OTHERS THEN
      v_failed_count := v_failed_count + 1;
      v_results := v_results || jsonb_build_array(jsonb_build_object(
        'idempotency_key', v_idem_key,
        'status', 'FAILED',
        'error', SQLERRM
      ));
    END;
  END LOOP;

  RETURN jsonb_build_object(
    'processed_count', v_processed_count,
    'duplicate_count', v_duplicate_count,
    'failed_count', v_failed_count,
    'results', v_results
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- RPC 5: record_payment_collection & verify_payment_collection
-- Two-step payment collection & Showroom verification workflow.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.record_payment_collection(
  p_idempotency_key TEXT,
  p_payer_org_id UUID,
  p_receiver_org_id UUID,
  p_amount NUMERIC(14,2),
  p_payment_method public.payment_method,
  p_reference_number TEXT DEFAULT NULL,
  p_bank_name TEXT DEFAULT NULL,
  p_cheque_date DATE DEFAULT NULL,
  p_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_role public.user_role;
  v_existing public.payment_collections%ROWTYPE;
  v_payer_org public.organizations%ROWTYPE;
  v_collection_id UUID;
  v_collection_no TEXT;
BEGIN
  SELECT * INTO v_existing
  FROM public.payment_collections
  WHERE idempotency_key = p_idempotency_key;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'status', 'DUPLICATE_IGNORED',
      'collection_id', v_existing.id,
      'collection_number', v_existing.collection_number,
      'verification_status', v_existing.status
    );
  END IF;

  SELECT * INTO v_payer_org FROM public.organizations WHERE id = p_payer_org_id AND deleted_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payer organization % not found.', p_payer_org_id;
  END IF;

  IF auth.uid() IS NOT NULL THEN
    v_role := public.auth_role();
    IF v_role IN ('SHOPKEEPER', 'SUB_DEALER') AND p_payer_org_id <> public.auth_org_id() AND p_receiver_org_id <> public.auth_org_id() THEN
      RAISE EXCEPTION 'Unauthorized: cannot record payment for unrelated organizations.' USING ERRCODE = '42501';
    ELSIF v_role = 'PROVINCE_MANAGER' AND v_payer_org.province_id <> public.auth_province_id() THEN
      RAISE EXCEPTION 'Unauthorized: payer organization is outside your assigned province.' USING ERRCODE = '42501';
    END IF;
  END IF;

  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Payment amount must be greater than zero.';
  END IF;

  v_collection_no := 'PAY-' || to_char(now(), 'YYYYMMDD') || '-' || UPPER(SUBSTRING(gen_random_uuid()::text FROM 1 FOR 6));

  INSERT INTO public.payment_collections (
    idempotency_key, collection_number, payer_org_id, receiver_org_id,
    amount, payment_method, reference_number, bank_name, cheque_date,
    status, collected_by, collected_at, notes
  ) VALUES (
    p_idempotency_key, v_collection_no, p_payer_org_id, p_receiver_org_id,
    p_amount, p_payment_method, p_reference_number, p_bank_name, p_cheque_date,
    'PENDING_VERIFICATION', auth.uid(), now(), p_notes
  )
  RETURNING id INTO v_collection_id;

  INSERT INTO public.shop_financial_snapshots (
    shop_org_id, counterparty_org_id, pending_verification_amount
  ) VALUES (
    p_payer_org_id, p_receiver_org_id, p_amount
  )
  ON CONFLICT (shop_org_id, counterparty_org_id) DO UPDATE
  SET pending_verification_amount = public.shop_financial_snapshots.pending_verification_amount + EXCLUDED.pending_verification_amount,
      last_updated_at = now();

  RETURN jsonb_build_object(
    'status', 'RECORDED',
    'collection_id', v_collection_id,
    'collection_number', v_collection_no,
    'verification_status', 'PENDING_VERIFICATION'
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.verify_payment_collection(
  p_collection_id UUID,
  p_decision public.payment_verification_status,
  p_rejection_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_role public.user_role;
  v_payment public.payment_collections%ROWTYPE;
BEGIN
  SELECT * INTO v_payment
  FROM public.payment_collections
  WHERE id = p_collection_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payment collection % not found.', p_collection_id;
  END IF;

  IF auth.uid() IS NOT NULL THEN
    v_role := public.auth_role();
    IF v_role NOT IN ('SUPER_ADMIN', 'SHOWROOM_ADMIN') THEN
      IF NOT (v_role = 'SHOPKEEPER' AND v_payment.receiver_org_id = public.auth_org_id()) THEN
        RAISE EXCEPTION 'Unauthorized: only HQ accounts admins or receiving shopkeepers can verify collections.'
          USING ERRCODE = '42501';
      END IF;
    END IF;
  END IF;

  IF p_decision NOT IN ('VERIFIED', 'REJECTED', 'BOUNCED') THEN
    RAISE EXCEPTION 'Decision must be VERIFIED, REJECTED, or BOUNCED.';
  END IF;

  IF v_payment.status <> 'PENDING_VERIFICATION' THEN
    RAISE EXCEPTION 'Payment % has already been processed (status: %).', v_payment.collection_number, v_payment.status;
  END IF;

  UPDATE public.payment_collections
  SET status = p_decision,
      verified_by = auth.uid(),
      verified_at = now(),
      rejection_reason = CASE WHEN p_decision <> 'VERIFIED' THEN p_rejection_reason ELSE NULL END
  WHERE id = p_collection_id;

  UPDATE public.shop_financial_snapshots
  SET pending_verification_amount = GREATEST(0.00, pending_verification_amount - v_payment.amount),
      last_updated_at = now()
  WHERE shop_org_id = v_payment.payer_org_id
    AND counterparty_org_id = v_payment.receiver_org_id;

  IF p_decision = 'VERIFIED' THEN
    INSERT INTO public.financial_settlements_ledger (
      idempotency_key, shop_org_id, counterparty_org_id, entry_type,
      payment_method_used, collected_credit_delta, reference_type,
      reference_id, description, recorded_by
    ) VALUES (
      'PAY-VER-' || v_payment.id::text,
      v_payment.payer_org_id,
      v_payment.receiver_org_id,
      'PAYMENT_RECEIVED_CREDIT',
      v_payment.payment_method,
      v_payment.amount,
      'PAYMENT_COLLECTION',
      v_payment.id,
      format('Verified %s payment (%s)', v_payment.payment_method, v_payment.collection_number),
      auth.uid()
    );
  END IF;

  RETURN jsonb_build_object(
    'collection_id', v_payment.id,
    'collection_number', v_payment.collection_number,
    'status', p_decision,
    'amount', v_payment.amount
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- Function Execution Grants
-- ----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.compute_barcode_hmac(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.generate_barcode_batch(UUID, UUID, TEXT, TEXT, INTEGER, NUMERIC, BOOLEAN, DATE, DATE, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.dispatch_shipment(TEXT, UUID, UUID, JSONB, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.receive_shipment(TEXT, UUID, JSONB, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.process_offline_sales_batch(UUID, JSONB) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.record_payment_collection(TEXT, UUID, UUID, NUMERIC, public.payment_method, TEXT, TEXT, DATE, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.verify_payment_collection(UUID, public.payment_verification_status, TEXT) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.compute_barcode_hmac(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.generate_barcode_batch(UUID, UUID, TEXT, TEXT, INTEGER, NUMERIC, BOOLEAN, DATE, DATE, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.dispatch_shipment(TEXT, UUID, UUID, JSONB, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.receive_shipment(TEXT, UUID, JSONB, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.process_offline_sales_batch(UUID, JSONB) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_payment_collection(TEXT, UUID, UUID, NUMERIC, public.payment_method, TEXT, TEXT, DATE, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.verify_payment_collection(UUID, public.payment_verification_status, TEXT) TO authenticated;
