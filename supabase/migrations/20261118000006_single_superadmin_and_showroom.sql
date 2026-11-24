-- ============================================================================
-- Migration 006: Single Super Admin & Single Central Showroom HQ Constraints
-- Central Showroom Enterprise ERP
-- ============================================================================

-- Guarantee strictly ONE SUPER_ADMIN role across the entire system
CREATE UNIQUE INDEX IF NOT EXISTS idx_user_roles_single_super_admin
  ON public.user_roles(role)
  WHERE role = 'SUPER_ADMIN';

-- Guarantee strictly ONE active Central Showroom HQ organization
CREATE UNIQUE INDEX IF NOT EXISTS idx_organizations_single_showroom_hq
  ON public.organizations(org_type)
  WHERE org_type = 'SHOWROOM_HQ' AND deleted_at IS NULL;

-- Normalize HQ display name from placeholder "Showroom A" to "Central Showroom HQ"
UPDATE public.organizations
SET name = 'Central Showroom HQ (Bagmati)'
WHERE code = 'SRA-HQ-001'
  AND org_type = 'SHOWROOM_HQ';
