-- ============================================================================
-- Phase 1 / Migration 005: Nepal 7-Province Geographic, Org & Catalog Seed Data
-- Showroom A Enterprise ERP (Multi-Tenant, Offline-First, Ledger-Backed)
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. All 7 Provinces of Nepal
-- ----------------------------------------------------------------------------
INSERT INTO public.provinces (id, code, name_en, name_np, capital_en) VALUES
  (1, 'KOS', 'Koshi Province', 'कोशी प्रदेश', 'Biratnagar'),
  (2, 'MAD', 'Madhesh Province', 'मधेश प्रदेश', 'Janakpur'),
  (3, 'BAG', 'Bagmati Province', 'बागमती प्रदेश', 'Hetauda'),
  (4, 'GAN', 'Gandaki Province', 'गण्डकी प्रदेश', 'Pokhara'),
  (5, 'LUM', 'Lumbini Province', 'लुम्बिनी प्रदेश', 'Deukhuri'),
  (6, 'KAR', 'Karnali Province', 'कर्णाली प्रदेश', 'Birendranagar'),
  (7, 'SUD', 'Sudurpashchim Province', 'सुदूरपश्चिम प्रदेश', 'Godawari')
ON CONFLICT (id) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 2. Key Districts & Regional Municipalities across all 7 Provinces
-- ----------------------------------------------------------------------------
INSERT INTO public.locations (id, province_id, parent_location_id, location_type, code, name_en, name_np) VALUES
  ('10000000-0000-4000-8000-000000000101', 1, NULL, 'DISTRICT', 'NP-KOS-MOR', 'Morang', 'मोरङ'),
  ('10000000-0000-4000-8000-000000000102', 1, '10000000-0000-4000-8000-000000000101', 'MUNICIPALITY', 'NP-KOS-BRT', 'Biratnagar Metropolitan', 'विराटनगर महानगरपालिका'),
  ('10000000-0000-4000-8000-000000000201', 2, NULL, 'DISTRICT', 'NP-MAD-PAR', 'Parsa', 'पर्सा'),
  ('10000000-0000-4000-8000-000000000202', 2, '10000000-0000-4000-8000-000000000201', 'MUNICIPALITY', 'NP-MAD-BRG', 'Birgunj Metropolitan', 'वीरगन्ज महानगरपालिका'),
  ('10000000-0000-4000-8000-000000000301', 3, NULL, 'DISTRICT', 'NP-BAG-KTM', 'Kathmandu', 'काठमाडौं'),
  ('10000000-0000-4000-8000-000000000302', 3, '10000000-0000-4000-8000-000000000301', 'MUNICIPALITY', 'NP-BAG-KMC', 'Kathmandu Metropolitan', 'काठमाडौं महानगरपालिका'),
  ('10000000-0000-4000-8000-000000000303', 3, NULL, 'DISTRICT', 'NP-BAG-CHT', 'Chitwan', 'चितवन'),
  ('10000000-0000-4000-8000-000000000304', 3, '10000000-0000-4000-8000-000000000303', 'MUNICIPALITY', 'NP-BAG-BHR', 'Bharatpur Metropolitan', 'भरतपुर महानगरपालिका'),
  ('10000000-0000-4000-8000-000000000401', 4, NULL, 'DISTRICT', 'NP-GAN-KAS', 'Kaski', 'कास्की'),
  ('10000000-0000-4000-8000-000000000402', 4, '10000000-0000-4000-8000-000000000401', 'MUNICIPALITY', 'NP-GAN-PKR', 'Pokhara Metropolitan', 'पोखरा महानगरपालिका'),
  ('10000000-0000-4000-8000-000000000501', 5, NULL, 'DISTRICT', 'NP-LUM-RUP', 'Rupandehi', 'रूपन्देही'),
  ('10000000-0000-4000-8000-000000000502', 5, '10000000-0000-4000-8000-000000000501', 'MUNICIPALITY', 'NP-LUM-BTL', 'Butwal Sub-Metropolitan', 'बुटवल उपमहानगरपालिका'),
  ('10000000-0000-4000-8000-000000000601', 6, NULL, 'DISTRICT', 'NP-KAR-SUR', 'Surkhet', 'सुर्खेत'),
  ('10000000-0000-4000-8000-000000000602', 6, '10000000-0000-4000-8000-000000000601', 'MUNICIPALITY', 'NP-KAR-BIR', 'Birendranagar Municipality', 'वीरेन्द्रनगर नगरपालिका'),
  ('10000000-0000-4000-8000-000000000701', 7, NULL, 'DISTRICT', 'NP-SUD-KAI', 'Kailali', 'कैलाली'),
  ('10000000-0000-4000-8000-000000000702', 7, '10000000-0000-4000-8000-000000000701', 'MUNICIPALITY', 'NP-SUD-DHG', 'Dhangadhi Sub-Metropolitan', 'धनगढी उपमहानगरपालिका')
ON CONFLICT (code) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 3. Showroom A HQ, Regional Shopkeepers & Sub-Dealers
-- ----------------------------------------------------------------------------
INSERT INTO public.organizations (
  id, code, name, org_type, parent_org_id, province_id, location_id,
  pan_vat_number, contact_person, phone, address_detail,
  settlement_mode, default_price_tier, credit_limit
) VALUES
  (
    '20000000-0000-4000-8000-000000000001',
    'SRA-HQ-001',
    'Showroom A Central Hub (Bagmati HQ)',
    'SHOWROOM_HQ',
    NULL,
    3,
    '10000000-0000-4000-8000-000000000302',
    '601234567',
    'Central Dispatch Desk',
    '+977-01-5550100',
    'Tripureshwor Trade Center, Kathmandu',
    'CONSIGNMENT',
    'WHOLESALE',
    0.00
  ),
  (
    '20000000-0000-4000-8000-000000000101',
    'SHP-KOS-001',
    'Koshi Valley Distributors',
    'SHOPKEEPER',
    '20000000-0000-4000-8000-000000000001',
    1,
    '10000000-0000-4000-8000-000000000102',
    '602111222',
    'Ramesh Adhikari',
    '+977-9852011223',
    'Main Road, Biratnagar-07',
    'CONSIGNMENT',
    'WHOLESALE',
    1500000.00
  ),
  (
    '20000000-0000-4000-8000-000000000201',
    'SHP-MAD-001',
    'Madhesh Trade Link',
    'SHOPKEEPER',
    '20000000-0000-4000-8000-000000000001',
    2,
    '10000000-0000-4000-8000-000000000202',
    '603222333',
    'Suresh Sah',
    '+977-9855022334',
    'Adarsha Nagar, Birgunj-10',
    'CREDIT_WHOLESALE',
    'WHOLESALE',
    2500000.00
  ),
  (
    '20000000-0000-4000-8000-000000000301',
    'SHP-BAG-001',
    'Narayani Electronics & Supply',
    'SHOPKEEPER',
    '20000000-0000-4000-8000-000000000001',
    3,
    '10000000-0000-4000-8000-000000000304',
    '604333444',
    'Bikash Shrestha',
    '+977-9855033445',
    'Pulchowk, Bharatpur-03',
    'CONSIGNMENT',
    'WHOLESALE',
    1200000.00
  ),
  (
    '20000000-0000-4000-8000-000000000401',
    'SHP-GAN-001',
    'Annapurna Regional Depot',
    'SHOPKEEPER',
    '20000000-0000-4000-8000-000000000001',
    4,
    '10000000-0000-4000-8000-000000000402',
    '605444555',
    'Dipendra Gurung',
    '+977-9856044556',
    'Chipledhunga, Pokhara-04',
    'CONSIGNMENT',
    'WHOLESALE',
    1800000.00
  ),
  (
    '20000000-0000-4000-8000-000000000501',
    'SHP-LUM-001',
    'Lumbini Highway Mart',
    'SHOPKEEPER',
    '20000000-0000-4000-8000-000000000001',
    5,
    '10000000-0000-4000-8000-000000000502',
    '606555666',
    'Prakash Gyawali',
    '+977-9857055667',
    'Traffic Chowk, Butwal-06',
    'HYBRID',
    'WHOLESALE',
    2000000.00
  ),
  (
    '20000000-0000-4000-8000-000000000601',
    'SHP-KAR-001',
    'Karnali Highland Enterprises',
    'SHOPKEEPER',
    '20000000-0000-4000-8000-000000000001',
    6,
    '10000000-0000-4000-8000-000000000602',
    '607666777',
    'Nabin Thapa',
    '+977-9858066778',
    'Birendra Chowk, Birendranagar-06',
    'CONSIGNMENT',
    'WHOLESALE',
    1000000.00
  ),
  (
    '20000000-0000-4000-8000-000000000701',
    'SHP-SUD-001',
    'Seti Mahakali Suppliers',
    'SHOPKEEPER',
    '20000000-0000-4000-8000-000000000001',
    7,
    '10000000-0000-4000-8000-000000000702',
    '608777888',
    'Harish Joshi',
    '+977-9858477889',
    'Chauraha, Dhangadhi-02',
    'CONSIGNMENT',
    'WHOLESALE',
    1100000.00
  ),
  (
    '20000000-0000-4000-8000-000000000602',
    'SUB-KAR-001',
    'Jumla Bazaar Sub-Dealer',
    'SUB_DEALER',
    '20000000-0000-4000-8000-000000000601',
    6,
    '10000000-0000-4000-8000-000000000602',
    '607999111',
    'Kamal Rokaya',
    '+977-9848311220',
    'Khalanga Bazaar, Jumla',
    'CONSIGNMENT',
    'SUB_DEALER',
    400000.00
  )
ON CONFLICT (code) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 4. Sample Products (SERIALIZED & BATCH_QUANTITY) & Multi-Tier Pricing (NPR)
-- ----------------------------------------------------------------------------
INSERT INTO public.products (
  id, sku_code, name, category, brand, unit_of_measure, tracking_mode, tax_rate_pct, reorder_level, specifications
) VALUES
  (
    '30000000-0000-4000-8000-000000000001',
    'INV2KVA',
    'Himalayan SineWave Inverter 2KVA',
    'Power Backup',
    'HimalayanVolt',
    'UNIT',
    'SERIALIZED',
    13.00,
    15,
    '{"capacity":"2000VA","warranty_months":24,"voltage":"24V"}'::jsonb
  ),
  (
    '30000000-0000-4000-8000-000000000002',
    'SOL330W',
    'Everest Mono PERC Solar Panel 330W',
    'Solar Energy',
    'EverestSun',
    'UNIT',
    'SERIALIZED',
    13.00,
    20,
    '{"wattage":"330W","cells":72,"warranty_years":10}'::jsonb
  ),
  (
    '30000000-0000-4000-8000-000000000003',
    'LED12W',
    'Bagmati Bright LED Bulb 12W (Box Pack)',
    'Lighting',
    'BagmatiLumen',
    'PCS',
    'BATCH_QUANTITY',
    13.00,
    100,
    '{"wattage":"12W","color_temp":"6500K","base":"B22"}'::jsonb
  ),
  (
    '30000000-0000-4000-8000-000000000004',
    'CBL25MM',
    'Copper Armoured Cable 2.5mm Coil (90m)',
    'Electrical Wiring',
    'NepalWire',
    'COIL',
    'BATCH_QUANTITY',
    13.00,
    30,
    '{"gauge":"2.5sqmm","length_m":90,"fire_retardant":true}'::jsonb
  )
ON CONFLICT (sku_code) DO NOTHING;

-- Pricing tiers (RETAIL, WHOLESALE, SUB_DEALER)
INSERT INTO public.product_price_tiers (product_id, tier, unit_price, min_quantity)
SELECT p.id, v.tier, v.price, v.min_qty
FROM public.products p
JOIN (
  VALUES
    ('INV2KVA', 'RETAIL'::public.price_tier,     28500.00, 1),
    ('INV2KVA', 'WHOLESALE'::public.price_tier,  24500.00, 1),
    ('INV2KVA', 'SUB_DEALER'::public.price_tier, 25800.00, 1),
    ('SOL330W', 'RETAIL'::public.price_tier,     16500.00, 1),
    ('SOL330W', 'WHOLESALE'::public.price_tier,  13800.00, 1),
    ('SOL330W', 'SUB_DEALER'::public.price_tier, 14600.00, 1),
    ('LED12W',  'RETAIL'::public.price_tier,       260.00, 1),
    ('LED12W',  'WHOLESALE'::public.price_tier,    185.00, 10),
    ('LED12W',  'SUB_DEALER'::public.price_tier,   210.00, 5),
    ('CBL25MM', 'RETAIL'::public.price_tier,      4200.00, 1),
    ('CBL25MM', 'WHOLESALE'::public.price_tier,   3450.00, 1),
    ('CBL25MM', 'SUB_DEALER'::public.price_tier,  3750.00, 1)
) AS v(sku, tier, price, min_qty)
  ON p.sku_code = v.sku
WHERE NOT EXISTS (
  SELECT 1 FROM public.product_price_tiers ppt
  WHERE ppt.product_id = p.id AND ppt.tier = v.tier AND ppt.is_active = true
);

-- ----------------------------------------------------------------------------
-- 5. Initial Showroom A HQ Stock Batch (Idempotent)
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  PERFORM public.generate_barcode_batch(
    '30000000-0000-4000-8000-000000000001'::uuid,
    '20000000-0000-4000-8000-000000000001'::uuid,
    'BAG',
    'B2611',
    10,
    24500.00,
    true,
    CURRENT_DATE,
    NULL,
    'SEED-INIT-INV2KVA-B2611'
  );

  PERFORM public.generate_barcode_batch(
    '30000000-0000-4000-8000-000000000003'::uuid,
    '20000000-0000-4000-8000-000000000001'::uuid,
    'BAG',
    'B2611',
    200,
    185.00,
    false,
    CURRENT_DATE,
    NULL,
    'SEED-INIT-LED12W-B2611'
  );
END $$;
