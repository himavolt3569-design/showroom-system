"use client";

import { useActionState, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ChevronLeft,
  ChevronRight,
  Edit3,
  KeyRound,
  Power,
  Search,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import {
  provisionUserAction,
  toggleUserActiveAction,
  updateUserRoleAndPinAction,
  type UserActionResult,
} from "@/app/actions/users";
import {
  OrgCombobox,
  type OrgComboboxOption,
} from "@/components/ui/OrgCombobox";
import { ORG_TYPE_LABELS, ROLE_BADGE_CLASSES, ROLE_LABELS } from "@/lib/nepal";
import { cn } from "@/lib/utils";
import type {
  OrganizationRow,
  ProvinceRow,
  UserRole,
} from "@/types/database";

export interface DirectoryUserItem {
  id: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  isActive: boolean;
  hasPin: boolean;
  role: UserRole;
  orgId: string;
  provinceId: number | null;
}

interface UserRoleManagerProps {
  currentUserId: string;
  currentRole: UserRole;
  currentOrgId: string;
  provinces: ProvinceRow[];
  organizations: OrganizationRow[];
  users: DirectoryUserItem[];
}

const initialResult: UserActionResult = { ok: false };

export function UserRoleManager({
  currentUserId,
  currentRole,
  currentOrgId,
  provinces,
  organizations,
  users,
}: UserRoleManagerProps) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("ALL");
  const [provinceFilter, setProvinceFilter] = useState("ALL");
  const [pageSize, setPageSize] = useState<number>(25);
  const [currentPage, setCurrentPage] = useState<number>(1);

  const [modalOpen, setModalOpen] = useState(false);
  const [modalKey, setModalKey] = useState(0);
  const [editingUser, setEditingUser] = useState<DirectoryUserItem | null>(
    null
  );
  const [formRole, setFormRole] = useState<UserRole>(
    currentRole === "SHOPKEEPER" ? "SHOPKEEPER" : "SHOPKEEPER"
  );
  const [formOrgId, setFormOrgId] = useState<string>(
    currentOrgId || organizations[0]?.id || ""
  );
  const [feedback, setFeedback] = useState<string | null>(null);

  const [createState, createFormAction, isCreating] = useActionState(
    provisionUserAction,
    initialResult
  );
  const [updateState, updateFormAction, isUpdating] = useActionState(
    updateUserRoleAndPinAction,
    initialResult
  );

  const activeState = editingUser ? updateState : createState;
  const isSaving = editingUser ? isUpdating : isCreating;

  const openedWithStateRef = useRef<UserActionResult | null>(null);
  const displayModalError =
    activeState !== openedWithStateRef.current ? activeState.error : undefined;

  useEffect(() => {
    if (
      modalOpen &&
      activeState !== openedWithStateRef.current &&
      activeState.ok
    ) {
      openedWithStateRef.current = activeState;
      setModalOpen(false);
      setEditingUser(null);
      setFeedback(activeState.message ?? "Saved successfully.");
      router.refresh();
    }
  }, [modalOpen, activeState, router]);

  useEffect(() => {
    setCurrentPage(1);
  }, [search, roleFilter, provinceFilter, pageSize]);

  const orgMap = useMemo(
    () => new Map(organizations.map((o) => [o.id, o])),
    [organizations]
  );
  const provMap = useMemo(
    () => new Map(provinces.map((p) => [p.id, p])),
    [provinces]
  );

  const assignableRoles: UserRole[] = useMemo(() => {
    if (editingUser?.role === "SUPER_ADMIN") {
      return ["SUPER_ADMIN"];
    }
    if (currentRole === "SUPER_ADMIN" || currentRole === "SHOWROOM_ADMIN") {
      return [
        "SHOWROOM_ADMIN",
        "DISPATCH_OFFICER",
        "PROVINCE_MANAGER",
        "SHOPKEEPER",
        "SUB_DEALER",
      ];
    }
    return ["SHOPKEEPER", "SUB_DEALER"];
  }, [currentRole, editingUser]);

  const selectableOrganizations = useMemo(() => {
    if (currentRole !== "SHOPKEEPER") {
      return organizations;
    }
    if (formRole === "SHOPKEEPER") {
      return organizations.filter((o) => o.id === currentOrgId);
    }
    return organizations.filter(
      (o) => o.org_type === "SUB_DEALER" && o.parent_org_id === currentOrgId
    );
  }, [organizations, currentRole, formRole, currentOrgId]);

  const orgComboboxOptions: OrgComboboxOption[] = useMemo(
    () =>
      selectableOrganizations.map((o) => {
        const prov = provMap.get(o.province_id);
        return {
          id: o.id,
          code: o.code,
          name: o.name,
          subtitle: prov ? `${prov.code} • ${prov.name_en}` : undefined,
          badge: ORG_TYPE_LABELS[o.org_type],
        };
      }),
    [selectableOrganizations, provMap]
  );

  useEffect(() => {
    if (!modalOpen) return;
    const isCurrentValid = selectableOrganizations.some(
      (o) => o.id === formOrgId
    );
    if (!isCurrentValid) {
      setFormOrgId(selectableOrganizations[0]?.id ?? "");
    }
  }, [modalOpen, selectableOrganizations, formOrgId]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter !== "ALL" && u.role !== roleFilter) return false;
      if (provinceFilter !== "ALL" && String(u.provinceId) !== provinceFilter)
        return false;
      if (!q) return true;
      const org = orgMap.get(u.orgId);
      return (
        u.fullName.toLowerCase().includes(q) ||
        (u.email ?? "").toLowerCase().includes(q) ||
        (u.phone ?? "").toLowerCase().includes(q) ||
        (org?.name ?? "").toLowerCase().includes(q) ||
        (org?.code ?? "").toLowerCase().includes(q)
      );
    });
  }, [users, search, roleFilter, provinceFilter, orgMap]);

  const totalPages = Math.max(1, Math.ceil(filteredUsers.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedUsers = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredUsers.slice(start, start + pageSize);
  }, [filteredUsers, safePage, pageSize]);

  function openCreate() {
    setEditingUser(null);
    openedWithStateRef.current = createState;
    const defaultRole: UserRole = "SHOPKEEPER";
    setFormRole(defaultRole);
    setFormOrgId(
      currentRole === "SHOPKEEPER"
        ? currentOrgId
        : (organizations[0]?.id ?? "")
    );
    setModalKey((k) => k + 1);
    setModalOpen(true);
  }

  function openEdit(u: DirectoryUserItem) {
    setEditingUser(u);
    openedWithStateRef.current = updateState;
    setFormRole(u.role);
    setFormOrgId(u.orgId);
    setModalKey((k) => k + 1);
    setModalOpen(true);
  }

  async function handleToggleActive(u: DirectoryUserItem) {
    const res = await toggleUserActiveAction(u.id, !u.isActive);
    setFeedback(res.message ?? res.error ?? null);
    router.refresh();
  }

  const showingFrom =
    filteredUsers.length === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const showingTo = Math.min(safePage * pageSize, filteredUsers.length);

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold text-slate-900">
            <Users className="h-5 w-5 text-emerald-600" />
            Staff, Shopkeeper &amp; Sub-Dealer RBAC Directory
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            {currentRole === "SHOPKEEPER"
              ? "Provision cashiers/staff for your own shop and user accounts for your linked Sub-Dealers."
              : "Provision ERP logins, assign organization & province claims, and manage 4–6 digit Offline POS PINs."}
          </p>
        </div>

        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-800"
        >
          <UserPlus className="h-4 w-4" />
          Provision User
        </button>
      </div>

      {feedback && (
        <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          <span>{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-xs font-semibold text-emerald-700 hover:underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Filter Bar */}
      <div className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm md:grid-cols-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, email, phone, shop..."
            className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm outline-none focus:border-slate-900"
          />
        </div>

        <select
          value={roleFilter}
          onChange={(e) => setRoleFilter(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-slate-900"
        >
          <option value="ALL">All RBAC Roles</option>
          {(Object.keys(ROLE_LABELS) as UserRole[]).map((r) => (
            <option key={r} value={r}>
              {ROLE_LABELS[r]}
            </option>
          ))}
        </select>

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
      </div>

      {/* Users Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-5 py-3">User</th>
                <th className="px-4 py-3">RBAC Role</th>
                <th className="px-4 py-3">Assigned Organization</th>
                <th className="px-4 py-3">Province Scope</th>
                <th className="px-4 py-3">Offline PIN</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-5 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {paginatedUsers.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="px-6 py-10 text-center text-sm text-slate-500"
                  >
                    No provisioned users match your filters.
                  </td>
                </tr>
              ) : (
                paginatedUsers.map((u) => {
                  const org = orgMap.get(u.orgId);
                  const prov = u.provinceId ? provMap.get(u.provinceId) : null;
                  const canEditRow = !(
                    currentRole === "SHOWROOM_ADMIN" && u.role === "SUPER_ADMIN"
                  );
                  const canToggleActive =
                    u.id !== currentUserId && u.role !== "SUPER_ADMIN";

                  return (
                    <tr key={u.id} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3.5">
                        <p className="font-semibold text-slate-900">
                          {u.fullName}
                        </p>
                        <p className="text-xs text-slate-500">
                          {u.email}
                          {u.phone ? ` • ${u.phone}` : ""}
                        </p>
                      </td>
                      <td className="px-4 py-3.5">
                        <span
                          className={cn(
                            "inline-flex rounded-md border px-2 py-0.5 text-xs font-semibold",
                            ROLE_BADGE_CLASSES[u.role]
                          )}
                        >
                          {ROLE_LABELS[u.role]}
                        </span>
                      </td>
                      <td className="px-4 py-3.5">
                        <p className="font-medium text-slate-800">
                          {org?.name ?? "Unassigned"}
                        </p>
                        <p className="font-mono text-xs text-slate-500">
                          {org?.code ?? u.orgId}
                        </p>
                      </td>
                      <td className="px-4 py-3.5 text-slate-700">
                        {prov ? `${prov.code} • ${prov.name_en}` : "HQ / All"}
                      </td>
                      <td className="px-4 py-3.5">
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-600">
                          <KeyRound className="h-3.5 w-3.5 text-slate-400" />
                          {u.hasPin ? "Configured" : "Not Set"}
                        </span>
                      </td>
                      <td className="px-4 py-3.5">
                        <span
                          className={cn(
                            "inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold",
                            u.isActive
                              ? "bg-emerald-50 text-emerald-700"
                              : "bg-red-50 text-red-700"
                          )}
                        >
                          {u.isActive ? "Active" : "Suspended"}
                        </span>
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        {canEditRow ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEdit(u)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                              Edit
                            </button>
                            {canToggleActive && (
                              <button
                                type="button"
                                onClick={() => handleToggleActive(u)}
                                title={u.isActive ? "Suspend User" : "Reactivate"}
                                className="inline-flex items-center rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100"
                              >
                                <Power className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        ) : (
                          <span className="text-xs text-slate-400">
                            Protected
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Footer */}
        <div className="flex flex-col gap-3 border-t border-slate-200 bg-slate-50 px-5 py-3 text-xs text-slate-600 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <span>
              Showing <strong className="text-slate-900">{showingFrom}</strong>–
              <strong className="text-slate-900">{showingTo}</strong> of{" "}
              <strong className="text-slate-900">{filteredUsers.length}</strong>
            </span>
            <label className="inline-flex items-center gap-1.5">
              <span>Per page:</span>
              <select
                value={pageSize}
                onChange={(e) => setPageSize(Number(e.target.value))}
                className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs font-semibold text-slate-800 outline-none"
              >
                <option value={25}>25</option>
                <option value={50}>50</option>
                <option value={100}>100</option>
              </select>
            </label>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              Prev
            </button>
            <span className="px-2 font-semibold text-slate-700">
              Page {safePage} / {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Next
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Provision / Edit User Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="mb-5 flex items-center justify-between border-b border-slate-100 pb-4">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  {editingUser
                    ? `Edit ${editingUser.fullName}`
                    : "Provision New ERP Account"}
                </h2>
                <p className="text-xs text-slate-500">
                  JWT custom claims (role, org_id, province_id, shop_id) sync
                  automatically in PostgreSQL.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setModalOpen(false);
                  setEditingUser(null);
                }}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {displayModalError && (
              <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">
                {displayModalError}
              </div>
            )}

            <form
              key={modalKey}
              action={editingUser ? updateFormAction : createFormAction}
              className="space-y-4"
            >
              {editingUser && (
                <input type="hidden" name="userId" value={editingUser.id} />
              )}

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
                    Full Name *
                  </label>
                  <input
                    name="fullName"
                    required
                    defaultValue={editingUser?.fullName ?? ""}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-900"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
                    Phone Number *
                  </label>
                  <input
                    name="phone"
                    required
                    defaultValue={editingUser?.phone ?? ""}
                    placeholder="+977-98..."
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-900"
                  />
                </div>
              </div>

              {!editingUser && (
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
                      Login Email *
                    </label>
                    <input
                      name="email"
                      type="email"
                      required
                      placeholder="staff@company.com"
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-900"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
                      Initial Password *
                    </label>
                    <input
                      name="password"
                      type="password"
                      required
                      minLength={8}
                      placeholder="Min 8 characters"
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-900"
                    />
                  </div>
                </div>
              )}

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
                    RBAC Role
                  </label>
                  <select
                    name="role"
                    value={formRole}
                    onChange={(e) => setFormRole(e.target.value as UserRole)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-slate-900"
                  >
                    {assignableRoles.map((r) => (
                      <option key={r} value={r}>
                        {ROLE_LABELS[r]}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
                    Assigned Organization
                  </label>
                  <OrgCombobox
                    name="orgId"
                    options={orgComboboxOptions}
                    value={formOrgId}
                    onChange={setFormOrgId}
                    placeholder={
                      currentRole === "SHOPKEEPER" && formRole === "SUB_DEALER"
                        ? "Select linked Sub-Dealer..."
                        : "Search shop by code or name..."
                    }
                  />
                  {currentRole === "SHOPKEEPER" &&
                    formRole === "SUB_DEALER" &&
                    selectableOrganizations.length === 0 && (
                      <p className="mt-1 text-[11px] text-amber-700">
                        Create a linked Sub-Dealer first under Provinces &amp;
                        Shops.
                      </p>
                    )}
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                {formRole === "PROVINCE_MANAGER" ? (
                  <div>
                    <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
                      Managed Province
                    </label>
                    <select
                      name="provinceId"
                      defaultValue={editingUser?.provinceId ?? 3}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-slate-900"
                    >
                      {provinces.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.code} — {p.name_en}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div className="rounded-lg border border-slate-100 bg-slate-50 px-3 py-2 text-xs text-slate-500">
                    Province &amp; shop claims are inherited automatically from
                    the selected organization.
                  </div>
                )}

                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
                    {editingUser
                      ? "Reset Offline POS PIN (Optional)"
                      : "Offline POS PIN (4–6 digits) *"}
                  </label>
                  <input
                    name="offlinePin"
                    type="password"
                    inputMode="numeric"
                    pattern="[0-9]{4,6}"
                    maxLength={6}
                    required={!editingUser}
                    placeholder={
                      editingUser ? "Leave blank to keep" : "e.g. 2083"
                    }
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-900"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={() => {
                    setModalOpen(false);
                    setEditingUser(null);
                  }}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSaving || !formOrgId}
                  className="rounded-lg bg-slate-900 px-5 py-2 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:opacity-60"
                >
                  {isSaving
                    ? "Saving..."
                    : editingUser
                      ? "Update User"
                      : "Create & Sync JWT"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
