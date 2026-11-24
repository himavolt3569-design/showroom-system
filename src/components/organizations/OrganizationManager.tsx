"use client";

import { useActionState, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Building2,
  Edit3,
  Plus,
  Power,
  Search,
  X,
} from "lucide-react";
import {
  createOrganizationAction,
  toggleOrganizationStatusAction,
  updateOrganizationAction,
  type OrgActionResult,
} from "@/app/actions/organizations";
import {
  ORG_TYPE_LABELS,
  PRICE_TIER_LABELS,
  SETTLEMENT_MODE_LABELS,
  formatNPR,
} from "@/lib/nepal";
import { cn } from "@/lib/utils";
import type {
  LocationRow,
  OrganizationRow,
  ProvinceRow,
  UserRole,
} from "@/types/database";

interface OrganizationManagerProps {
  currentRole: UserRole;
  currentOrgId: string;
  currentProvinceId: number | null;
  initialProvinceFilter: string;
  provinces: ProvinceRow[];
  locations: LocationRow[];
  organizations: OrganizationRow[];
}

const initialResult: OrgActionResult = { ok: false };

export function OrganizationManager({
  currentRole,
  currentOrgId,
  currentProvinceId,
  initialProvinceFilter,
  provinces,
  locations,
  organizations,
}: OrganizationManagerProps) {
  const router = useRouter();
  const canMutate = ["SUPER_ADMIN", "SHOWROOM_ADMIN", "SHOPKEEPER"].includes(
    currentRole
  );
  const isShopkeeper = currentRole === "SHOPKEEPER";

  const [search, setSearch] = useState("");
  const [provinceFilter, setProvinceFilter] = useState(initialProvinceFilter);
  const [orgTypeFilter, setOrgTypeFilter] = useState("ALL");
  const [settlementFilter, setSettlementFilter] = useState("ALL");

  const [modalOpen, setModalOpen] = useState(false);
  const [editingOrg, setEditingOrg] = useState<OrganizationRow | null>(null);
  const [formProvinceId, setFormProvinceId] = useState<number>(
    currentProvinceId ?? 3
  );
  const [formOrgType, setFormOrgType] = useState<
    "REGIONAL_WAREHOUSE" | "SHOPKEEPER" | "SUB_DEALER"
  >(isShopkeeper ? "SUB_DEALER" : "SHOPKEEPER");
  const [statusFeedback, setStatusFeedback] = useState<string | null>(null);

  const [createState, createFormAction, isCreating] = useActionState(
    createOrganizationAction,
    initialResult
  );
  const [updateState, updateFormAction, isUpdating] = useActionState(
    updateOrganizationAction,
    initialResult
  );

  const activeMutationState = editingOrg ? updateState : createState;
  const isSaving = editingOrg ? isUpdating : isCreating;

  useEffect(() => {
    if (activeMutationState.ok) {
      setModalOpen(false);
      setEditingOrg(null);
      router.refresh();
    }
  }, [activeMutationState, router]);

  const provinceMap = useMemo(
    () => new Map(provinces.map((p) => [p.id, p])),
    [provinces]
  );
  const locationMap = useMemo(
    () => new Map(locations.map((l) => [l.id, l])),
    [locations]
  );
  const orgMap = useMemo(
    () => new Map(organizations.map((o) => [o.id, o])),
    [organizations]
  );

  const parentCandidates = useMemo(() => {
    if (formOrgType === "SUB_DEALER") {
      return organizations.filter((o) => o.org_type === "SHOPKEEPER");
    }
    return organizations.filter((o) => o.org_type === "SHOWROOM_HQ");
  }, [organizations, formOrgType]);

  const filteredLocations = useMemo(
    () => locations.filter((l) => l.province_id === formProvinceId),
    [locations, formProvinceId]
  );

  const filteredOrgs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return organizations.filter((org) => {
      if (
        provinceFilter !== "ALL" &&
        String(org.province_id) !== provinceFilter
      ) {
        return false;
      }
      if (orgTypeFilter !== "ALL" && org.org_type !== orgTypeFilter) {
        return false;
      }
      if (
        settlementFilter !== "ALL" &&
        org.settlement_mode !== settlementFilter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        org.name.toLowerCase().includes(q) ||
        org.code.toLowerCase().includes(q) ||
        org.contact_person.toLowerCase().includes(q) ||
        (org.pan_vat_number ?? "").toLowerCase().includes(q) ||
        org.phone.toLowerCase().includes(q)
      );
    });
  }, [organizations, search, provinceFilter, orgTypeFilter, settlementFilter]);

  function openCreateModal() {
    setEditingOrg(null);
    setFormProvinceId(
      provinceFilter !== "ALL"
        ? Number(provinceFilter)
        : (currentProvinceId ?? 3)
    );
    setFormOrgType(isShopkeeper ? "SUB_DEALER" : "SHOPKEEPER");
    setModalOpen(true);
  }

  function openEditModal(org: OrganizationRow) {
    setEditingOrg(org);
    setFormProvinceId(org.province_id);
    setFormOrgType(
      org.org_type === "SHOWROOM_HQ" ? "REGIONAL_WAREHOUSE" : org.org_type
    );
    setModalOpen(true);
  }

  async function handleToggleStatus(org: OrganizationRow) {
    const res = await toggleOrganizationStatusAction(org.id, !org.is_active);
    setStatusFeedback(res.message ?? res.error ?? null);
    router.refresh();
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold text-slate-900">
            <Building2 className="h-5 w-5 text-emerald-600" />
            Provinces, Shopkeepers &amp; Sub-Dealers
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Manage regional distribution nodes across all 7 provinces of Nepal,
            credit limits, PAN/VAT, and settlement models.
          </p>
        </div>

        {canMutate && (
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-800"
          >
            <Plus className="h-4 w-4" />
            {isShopkeeper ? "Add Sub-Dealer" : "Add Organization"}
          </button>
        )}
      </div>

      {statusFeedback && (
        <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-700 shadow-sm">
          <span>{statusFeedback}</span>
          <button
            type="button"
            onClick={() => setStatusFeedback(null)}
            className="text-xs font-semibold text-slate-400 hover:text-slate-700"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Filters Bar */}
      <div className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm md:grid-cols-4">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search code, shop, PAN/VAT..."
            className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm outline-none focus:border-slate-900"
          />
        </div>

        <select
          value={provinceFilter}
          onChange={(e) => setProvinceFilter(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-slate-900"
        >
          <option value="ALL">All 7 Provinces</option>
          {provinces.map((p) => (
            <option key={p.id} value={String(p.id)}>
              {p.code} — {p.name_en}
            </option>
          ))}
        </select>

        <select
          value={orgTypeFilter}
          onChange={(e) => setOrgTypeFilter(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-slate-900"
        >
          <option value="ALL">All Organization Types</option>
          <option value="SHOWROOM_HQ">Showroom HQ</option>
          <option value="REGIONAL_WAREHOUSE">Regional Warehouse</option>
          <option value="SHOPKEEPER">Shopkeeper</option>
          <option value="SUB_DEALER">Sub-Dealer</option>
        </select>

        <select
          value={settlementFilter}
          onChange={(e) => setSettlementFilter(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-slate-900"
        >
          <option value="ALL">All Settlement Modes</option>
          <option value="CONSIGNMENT">Consignment</option>
          <option value="CREDIT_WHOLESALE">Credit Wholesale</option>
          <option value="HYBRID">Hybrid</option>
        </select>
      </div>

      {/* Directory Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-5 py-3">Organization</th>
                <th className="px-4 py-3">Type &amp; Parent</th>
                <th className="px-4 py-3">Province / Location</th>
                <th className="px-4 py-3">Contact &amp; PAN/VAT</th>
                <th className="px-4 py-3">Settlement &amp; Tier</th>
                <th className="px-4 py-3 text-right">Credit Limit</th>
                <th className="px-4 py-3">Status</th>
                {canMutate && <th className="px-5 py-3 text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredOrgs.length === 0 ? (
                <tr>
                  <td
                    colSpan={canMutate ? 8 : 7}
                    className="px-6 py-10 text-center text-sm text-slate-500"
                  >
                    No organizations match your active filters.
                  </td>
                </tr>
              ) : (
                filteredOrgs.map((org) => {
                  const prov = provinceMap.get(org.province_id);
                  const loc = org.location_id
                    ? locationMap.get(org.location_id)
                    : null;
                  const parent = org.parent_org_id
                    ? orgMap.get(org.parent_org_id)
                    : null;
                  const canEditRow =
                    currentRole === "SUPER_ADMIN" ||
                    currentRole === "SHOWROOM_ADMIN" ||
                    (isShopkeeper &&
                      org.org_type === "SUB_DEALER" &&
                      org.parent_org_id === currentOrgId);

                  return (
                    <tr key={org.id} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3.5">
                        <p className="font-semibold text-slate-900">
                          {org.name}
                        </p>
                        <p className="font-mono text-xs text-slate-500">
                          {org.code}
                        </p>
                      </td>
                      <td className="px-4 py-3.5">
                        <span className="inline-flex rounded-md border border-slate-200 bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-800">
                          {ORG_TYPE_LABELS[org.org_type]}
                        </span>
                        {parent && (
                          <p className="mt-1 text-xs text-slate-500">
                            Under: {parent.name}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3.5">
                        <p className="font-medium text-slate-800">
                          {prov ? `${prov.code} • ${prov.name_en}` : `P${org.province_id}`}
                        </p>
                        <p className="text-xs text-slate-500">
                          {loc?.name_en ?? org.address_detail ?? "—"}
                        </p>
                      </td>
                      <td className="px-4 py-3.5">
                        <p className="text-slate-800">{org.contact_person}</p>
                        <p className="text-xs text-slate-500">
                          {org.phone}
                          {org.pan_vat_number ? ` • PAN ${org.pan_vat_number}` : ""}
                        </p>
                      </td>
                      <td className="px-4 py-3.5">
                        <p className="text-xs font-semibold text-slate-800">
                          {SETTLEMENT_MODE_LABELS[org.settlement_mode]}
                        </p>
                        <p className="text-xs text-slate-500">
                          Tier: {PRICE_TIER_LABELS[org.default_price_tier]}
                        </p>
                      </td>
                      <td className="px-4 py-3.5 text-right font-semibold tabular-nums text-slate-900">
                        {formatNPR(org.credit_limit, { showDecimals: false })}
                      </td>
                      <td className="px-4 py-3.5">
                        <span
                          className={cn(
                            "inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold",
                            org.is_active
                              ? "bg-emerald-50 text-emerald-700"
                              : "bg-slate-200 text-slate-600"
                          )}
                        >
                          {org.is_active ? "Active" : "Paused"}
                        </span>
                      </td>
                      {canMutate && (
                        <td className="px-5 py-3.5 text-right">
                          {canEditRow && org.org_type !== "SHOWROOM_HQ" ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => openEditModal(org)}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => handleToggleStatus(org)}
                                title={org.is_active ? "Pause" : "Activate"}
                                className="inline-flex items-center rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100"
                              >
                                <Power className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          ) : (
                            <span className="text-xs text-slate-400">—</span>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create / Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="mb-5 flex items-center justify-between border-b border-slate-100 pb-4">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  {editingOrg
                    ? `Edit ${editingOrg.name}`
                    : isShopkeeper
                      ? "Register Linked Sub-Dealer"
                      : "Register New Distribution Node"}
                </h2>
                <p className="text-xs text-slate-500">
                  Enforced by PostgreSQL RLS and multi-tier organization hierarchy.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setModalOpen(false);
                  setEditingOrg(null);
                }}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {activeMutationState.error && (
              <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">
                {activeMutationState.error}
              </div>
            )}

            <form
              action={editingOrg ? updateFormAction : createFormAction}
              className="space-y-4"
            >
              {editingOrg && (
                <input type="hidden" name="id" value={editingOrg.id} />
              )}

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
                    Org Code
                  </label>
                  <input
                    name="code"
                    required
                    readOnly={Boolean(editingOrg)}
                    defaultValue={editingOrg?.code ?? ""}
                    placeholder="SHP-BAG-002"
                    className={cn(
                      "w-full rounded-lg border border-slate-300 px-3 py-2 text-sm uppercase outline-none focus:border-slate-900",
                      editingOrg && "bg-slate-100 text-slate-500"
                    )}
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
                    Organization Name
                  </label>
                  <input
                    name="name"
                    required
                    defaultValue={editingOrg?.name ?? ""}
                    placeholder="Himalaya Traders Pokhara"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-900"
                  />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
                    Organization Type
                  </label>
                  <select
                    name="orgType"
                    value={formOrgType}
                    disabled={isShopkeeper}
                    onChange={(e) =>
                      setFormOrgType(
                        e.target.value as
                          | "REGIONAL_WAREHOUSE"
                          | "SHOPKEEPER"
                          | "SUB_DEALER"
                      )
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-slate-900 disabled:bg-slate-100"
                  >
                    {!isShopkeeper && (
                      <>
                        <option value="SHOPKEEPER">Shopkeeper</option>
                        <option value="REGIONAL_WAREHOUSE">
                          Regional Warehouse
                        </option>
                      </>
                    )}
                    <option value="SUB_DEALER">Sub-Dealer</option>
                  </select>
                  {isShopkeeper && (
                    <input type="hidden" name="orgType" value="SUB_DEALER" />
                  )}
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
                    Parent Organization
                  </label>
                  {isShopkeeper ? (
                    <>
                      <input
                        type="hidden"
                        name="parentOrgId"
                        value={currentOrgId}
                      />
                      <input
                        readOnly
                        value={orgMap.get(currentOrgId)?.name ?? "Your Shop"}
                        className="w-full rounded-lg border border-slate-200 bg-slate-100 px-3 py-2 text-sm text-slate-600"
                      />
                    </>
                  ) : (
                    <select
                      name="parentOrgId"
                      defaultValue={
                        editingOrg?.parent_org_id ??
                        parentCandidates[0]?.id ??
                        ""
                      }
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-slate-900"
                    >
                      {parentCandidates.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.code} — {p.name}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
                    Province (Nepal)
                  </label>
                  <select
                    name="provinceId"
                    value={formProvinceId}
                    onChange={(e) => setFormProvinceId(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-slate-900"
                  >
                    {provinces.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.id}. {p.name_en} ({p.code})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
                    District / Municipality
                  </label>
                  <select
                    name="locationId"
                    defaultValue={editingOrg?.location_id ?? ""}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-slate-900"
                  >
                    <option value="">Select Location (Optional)</option>
                    {filteredLocations.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name_en} ({l.location_type})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
                    Contact Person
                  </label>
                  <input
                    name="contactPerson"
                    required
                    defaultValue={editingOrg?.contact_person ?? ""}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-900"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
                    Phone
                  </label>
                  <input
                    name="phone"
                    required
                    defaultValue={editingOrg?.phone ?? ""}
                    placeholder="+977-98..."
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-900"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
                    PAN / VAT Number
                  </label>
                  <input
                    name="panVatNumber"
                    defaultValue={editingOrg?.pan_vat_number ?? ""}
                    placeholder="601234567"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-900"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
                  Address Detail
                </label>
                <input
                  name="addressDetail"
                  defaultValue={editingOrg?.address_detail ?? ""}
                  placeholder="Street, Ward No., City"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-900"
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
                    Settlement Mode
                  </label>
                  <select
                    name="settlementMode"
                    defaultValue={editingOrg?.settlement_mode ?? "CONSIGNMENT"}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-slate-900"
                  >
                    <option value="CONSIGNMENT">Consignment</option>
                    <option value="CREDIT_WHOLESALE">Credit Wholesale</option>
                    <option value="HYBRID">Hybrid</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
                    Default Price Tier
                  </label>
                  <select
                    name="defaultPriceTier"
                    defaultValue={
                      editingOrg?.default_price_tier ??
                      (formOrgType === "SUB_DEALER"
                        ? "SUB_DEALER"
                        : "WHOLESALE")
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-slate-900"
                  >
                    <option value="WHOLESALE">Wholesale</option>
                    <option value="SUB_DEALER">Sub-Dealer</option>
                    <option value="RETAIL">Retail</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
                    Credit Limit (NPR)
                  </label>
                  <input
                    name="creditLimit"
                    type="number"
                    min={0}
                    step="0.01"
                    defaultValue={editingOrg?.credit_limit ?? 500000}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums outline-none focus:border-slate-900"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={() => {
                    setModalOpen(false);
                    setEditingOrg(null);
                  }}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="rounded-lg bg-slate-900 px-5 py-2 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:opacity-60"
                >
                  {isSaving
                    ? "Saving..."
                    : editingOrg
                      ? "Save Changes"
                      : "Create Organization"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
