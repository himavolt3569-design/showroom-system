-- ============================================================================
-- Phase 1 / Migration 005: Nepal 7-Province Geographic & Central Store HQ Seed
-- Central Store & Retail Network Enterprise ERP (Multi-Tenant, Offline-First)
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
-- 2. Key Districts & Regional Municipalities across all 7 Provinces (16 rows)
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
-- 3. Central Store HQ (Bagmati) — No Demo Shops or Demo Products
-- ----------------------------------------------------------------------------
INSERT INTO public.organizations (
  id, code, name, org_type, parent_org_id, province_id, location_id,
  pan_vat_number, contact_person, phone, address_detail,
  settlement_mode, default_price_tier, credit_limit
) VALUES
  (
    '20000000-0000-4000-8000-000000000001',
    'SRA-HQ-001',
    'Central Store HQ (Bagmati)',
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
  )
ON CONFLICT (code) DO NOTHING;
