"use client";

import {
  useActionState,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Edit3,
  FileSpreadsheet,
  Plus,
  Power,
  Search,
  Store,
  Upload,
  UserPlus,
  X,
} from "lucide-react";
import {
  bulkImportShopsCsvAction,
  createOrganizationAction,
  createShopWithOwnerAction,
  toggleOrganizationStatusAction,
  updateOrganizationAction,
  type BulkShopImportResult,
  type BulkShopImportRow,
  type OrgActionResult,
} from "@/app/actions/organizations";
import {
  OrgCombobox,
  type OrgComboboxOption,
} from "@/components/ui/OrgCombobox";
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

type ModalMode = "node_create" | "node_edit" | "shop_with_owner";

const initialResult: OrgActionResult = { ok: false };

const SAMPLE_CSV = [
  "name,province_code,contact_person,phone,pan_vat,address,settlement_mode,credit_limit,owner_email,owner_password,offline_pin",
  "Annapurna Mart Pokhara,GAN,Sita Gurung,+977-9801112233,601112223,Lakeside Ward 6 Pokhara,CONSIGNMENT,500000,annapurna.pkr@company.com,Pass12345!,2083",
  "Koshi Traders Biratnagar,KOS,Ram Thapa,+977-9804445566,,Main Road Biratnagar,CREDIT_WHOLESALE,750000,koshi.brt@company.com,Pass12345!,4567",
].join("\n");

function parseCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      cells.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

function parseShopsCsv(rawText: string): {
  rows: BulkShopImportRow[];
  parseError?: string;
} {
  const cleaned = rawText.replace(/^\uFEFF/, "").trim();
  if (!cleaned) {
    return { rows: [], parseError: "Paste or upload CSV rows first." };
  }

  const lines = cleaned
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length < 2) {
    return {
      rows: [],
      parseError: "CSV must include a header row and at least one shop data row.",
    };
  }

  const headers = parseCsvLine(lines[0]).map((h) =>
    h.toLowerCase().replace(/[^a-z0-9_]/g, "")
  );

  const idx = (key: string) => headers.indexOf(key);
  const nameIdx = idx("name");
  const provIdx = idx("province_code");
  const contactIdx = idx("contact_person");
  const phoneIdx = idx("phone");

  if (nameIdx === -1 || provIdx === -1 || contactIdx === -1 || phoneIdx === -1) {
    return {
      rows: [],
      parseError:
        "Missing required CSV headers: name, province_code, contact_person, phone.",
    };
  }

  const getCell = (cells: string[], key: string): string => {
    const pos = idx(key);
    return pos >= 0 && pos < cells.length ? cells[pos].trim() : "";
  };

  const rows: BulkShopImportRow[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cells = parseCsvLine(lines[i]);
    if (cells.every((c) => c === "")) continue;
    rows.push({
      name: getCell(cells, "name"),
      province_code: getCell(cells, "province_code"),
      contact_person: getCell(cells, "contact_person"),
      phone: getCell(cells, "phone"),
      pan_vat: getCell(cells, "pan_vat"),
      address: getCell(cells, "address"),
      settlement_mode: getCell(cells, "settlement_mode"),
      credit_limit: getCell(cells, "credit_limit"),
      owner_email: getCell(cells, "owner_email"),
      owner_password: getCell(cells, "owner_password"),
      offline_pin: getCell(cells, "offline_pin"),
    });
  }

  return { rows };
}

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
  const isStoreAdmin =
    currentRole === "SUPER_ADMIN" || currentRole === "SHOWROOM_ADMIN";
  const isShopkeeper = currentRole === "SHOPKEEPER";

  const [search, setSearch] = useState("");
  const [provinceFilter, setProvinceFilter] = useState(initialProvinceFilter);
  const [orgTypeFilter, setOrgTypeFilter] = useState("ALL");
  const [settlementFilter, setSettlementFilter] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [pageSize, setPageSize] = useState<number>(25);
  const [currentPage, setCurrentPage] = useState<number>(1);

  const [modalOpen, setModalOpen] = useState(false);
  const [modalMode, setModalMode] = useState<ModalMode>("shop_with_owner");
  const [modalInstanceKey, setModalInstanceKey] = useState(0);
  const [orgFormIdemKey, setOrgFormIdemKey] = useState<string>("");
  const [editingOrg, setEditingOrg] = useState<OrganizationRow | null>(null);
  const [formProvinceId, setFormProvinceId] = useState<number>(
    currentProvinceId ?? 3
  );
  const [formOrgType, setFormOrgType] = useState<
    "REGIONAL_WAREHOUSE" | "SHOPKEEPER" | "SUB_DEALER"
  >(isShopkeeper ? "SUB_DEALER" : "SHOPKEEPER");
  const [formParentOrgId, setFormParentOrgId] = useState<string>("");
  const [statusFeedback, setStatusFeedback] = useState<string | null>(null);

  const [csvModalOpen, setCsvModalOpen] = useState(false);
  const [csvText, setCsvText] = useState("");
  const [csvParseError, setCsvParseError] = useState<string | null>(null);
  const [csvResult, setCsvResult] = useState<BulkShopImportResult | null>(null);
  const [isCsvPending, startCsvTransition] = useTransition();

  const [createState, createFormAction, isCreating] = useActionState(
    createOrganizationAction,
    initialResult
  );
  const [shopOwnerState, shopOwnerFormAction, isCreatingWithOwner] =
    useActionState(createShopWithOwnerAction, initialResult);
  const [updateState, updateFormAction, isUpdating] = useActionState(
    updateOrganizationAction,
    initialResult
  );

  const activeMutationState =
    modalMode === "node_edit"
      ? updateState
      : modalMode === "shop_with_owner"
        ? shopOwnerState
        : createState;
  const isSaving =
    modalMode === "node_edit"
      ? isUpdating
      : modalMode === "shop_with_owner"
        ? isCreatingWithOwner
        : isCreating;

  const openedWithStateRef = useRef<OrgActionResult | null>(null);
  const displayMutationError =
    activeMutationState !== openedWithStateRef.current
      ? activeMutationState.error
      : undefined;

  useEffect(() => {
    if (
      modalOpen &&
      activeMutationState !== openedWithStateRef.current &&
      activeMutationState.ok
    ) {
      openedWithStateRef.current = activeMutationState;
      setOrgFormIdemKey("");
      setModalOpen(false);
      setEditingOrg(null);
      setStatusFeedback(activeMutationState.message ?? "Saved successfully.");
      router.refresh();
    }
  }, [modalOpen, activeMutationState, router]);

  useEffect(() => {
    setCurrentPage(1);
  }, [
    search,
    provinceFilter,
    orgTypeFilter,
    settlementFilter,
    statusFilter,
    pageSize,
  ]);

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

  const hqOrg = useMemo(
    () => organizations.find((o) => o.org_type === "SHOWROOM_HQ") ?? null,
    [organizations]
  );

  const summaryCounts = useMemo(() => {
    let shops = 0;
    let active = 0;
    let paused = 0;
    let subDealers = 0;
    for (const o of organizations) {
      if (o.org_type === "SHOPKEEPER") shops++;
      if (o.org_type === "SUB_DEALER") subDealers++;
      if (o.is_active) active++;
      else paused++;
    }
    return {
      totalShops: shops,
      totalNodes: organizations.length,
      active,
      paused,
      subDealers,
    };
  }, [organizations]);

  const parentComboboxOptions: OrgComboboxOption[] = useMemo(() => {
    const candidates =
      formOrgType === "SUB_DEALER"
        ? organizations.filter(
            (o) =>
              (o.org_type === "SHOPKEEPER" || o.org_type === "SHOWROOM_HQ") &&
              o.id !== editingOrg?.id
          )
        : organizations.filter(
            (o) =>
              (o.org_type === "SHOWROOM_HQ" ||
                o.org_type === "REGIONAL_WAREHOUSE") &&
              o.id !== editingOrg?.id
          );

    return candidates.map((o) => {
      const prov = provinceMap.get(o.province_id);
      return {
        id: o.id,
        code: o.code,
        name: o.name,
        subtitle: prov ? `${prov.code} • ${prov.name_en}` : undefined,
        badge: ORG_TYPE_LABELS[o.org_type],
      };
    });
  }, [organizations, formOrgType, editingOrg, provinceMap]);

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
      if (statusFilter === "ACTIVE" && !org.is_active) return false;
      if (statusFilter === "PAUSED" && org.is_active) return false;
      if (!q) return true;
      return (
        org.name.toLowerCase().includes(q) ||
        org.code.toLowerCase().includes(q) ||
        org.contact_person.toLowerCase().includes(q) ||
        (org.pan_vat_number ?? "").toLowerCase().includes(q) ||
        org.phone.toLowerCase().includes(q)
      );
    });
  }, [
    organizations,
    search,
    provinceFilter,
    orgTypeFilter,
    settlementFilter,
    statusFilter,
  ]);

  const totalPages = Math.max(1, Math.ceil(filteredOrgs.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedOrgs = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredOrgs.slice(start, start + pageSize);
  }, [filteredOrgs, safePage, pageSize]);

  const parsedCsvPreview = useMemo(() => {
    if (!csvText.trim()) return null;
    return parseShopsCsv(csvText);
  }, [csvText]);

  function openShopWithOwnerModal() {
    setEditingOrg(null);
    setModalMode("shop_with_owner");
    openedWithStateRef.current = shopOwnerState;
    const defaultType = isShopkeeper ? "SUB_DEALER" : "SHOPKEEPER";
    setFormOrgType(defaultType);
    setFormProvinceId(
      provinceFilter !== "ALL"
        ? Number(provinceFilter)
        : (currentProvinceId ?? 3)
    );
    setFormParentOrgId(
      isShopkeeper
        ? currentOrgId
        : (hqOrg?.id ?? organizations[0]?.id ?? "")
    );
    setModalInstanceKey((k) => k + 1);
    setModalOpen(true);
  }

  function openCreateNodeModal() {
    setEditingOrg(null);
    setModalMode("node_create");
    openedWithStateRef.current = createState;
    const defaultType = isShopkeeper ? "SUB_DEALER" : "SHOPKEEPER";
    setFormOrgType(defaultType);
    setFormProvinceId(
      provinceFilter !== "ALL"
        ? Number(provinceFilter)
        : (currentProvinceId ?? 3)
    );
    setFormParentOrgId(
      isShopkeeper
        ? currentOrgId
        : (hqOrg?.id ?? organizations[0]?.id ?? "")
    );
    setModalInstanceKey((k) => k + 1);
    setModalOpen(true);
  }

  function openEditModal(org: OrganizationRow) {
    setEditingOrg(org);
    setModalMode("node_edit");
    openedWithStateRef.current = updateState;
    setFormProvinceId(org.province_id);
    setFormOrgType(
      org.org_type === "SHOWROOM_HQ" ? "REGIONAL_WAREHOUSE" : org.org_type
    );
    setFormParentOrgId(org.parent_org_id ?? hqOrg?.id ?? "");
    setModalInstanceKey((k) => k + 1);
    setModalOpen(true);
  }

  async function handleToggleStatus(org: OrganizationRow) {
    const res = await toggleOrganizationStatusAction(org.id, !org.is_active);
    setStatusFeedback(res.message ?? res.error ?? null);
    router.refresh();
  }

  function handleCsvFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setCsvText(typeof reader.result === "string" ? reader.result : "");
      setCsvParseError(null);
      setCsvResult(null);
    };
    reader.readAsText(file);
  }

  function handleDownloadSampleCsv() {
    const blob = new Blob([SAMPLE_CSV], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "nepal-shops-import-template.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  function handleRunBulkImport() {
    const parsed = parseShopsCsv(csvText);
    if (parsed.parseError || parsed.rows.length === 0) {
      setCsvParseError(
        parsed.parseError ?? "No valid rows found in CSV input."
      );
      return;
    }
    setCsvParseError(null);
    startCsvTransition(async () => {
      const res = await bulkImportShopsCsvAction(parsed.rows);
      setCsvResult(res);
      if (res.createdCount > 0) {
        setStatusFeedback(
          `Bulk import finished: ${res.createdCount} created, ${res.failedCount} failed.`
        );
        router.refresh();
      }
    });
  }

  const showingFrom =
    filteredOrgs.length === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const showingTo = Math.min(safePage * pageSize, filteredOrgs.length);

  return (
    <div className="space-y-5">
      {/* Header & Onboarding Actions */}
      <div className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold text-slate-900">
            <Building2 className="h-5 w-5 text-emerald-600" />
            Provinces, Shops &amp; Sub-Dealers Directory
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Onboard hundreds of retail shops, provision owner logins in one
            step, and manage Nepal distribution nodes across 7 provinces.
          </p>
        </div>

        {canMutate && (
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={openShopWithOwnerModal}
              className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-800"
            >
              <Store className="h-4 w-4 text-emerald-400" />
              {isShopkeeper
                ? "New Sub-Dealer + Owner"
                : "New Shop + Owner Account"}
            </button>

            <button
              type="button"
              onClick={openCreateNodeModal}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              <Plus className="h-4 w-4" />
              {isShopkeeper ? "Add Node Only" : "Add Organization"}
            </button>

            {isStoreAdmin && (
              <button
                type="button"
                onClick={() => {
                  setCsvResult(null);
                  setCsvParseError(null);
                  setCsvModalOpen(true);
                }}
                className="inline-flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm font-semibold text-emerald-800 transition hover:bg-emerald-100"
              >
                <FileSpreadsheet className="h-4 w-4" />
                Bulk CSV Import
              </button>
            )}
          </div>
        )}
      </div>

      {/* Summary Counts */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Total Shops
          </p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-slate-900">
            {summaryCounts.totalShops}
          </p>
          <p className="mt-0.5 text-xs text-slate-500">
            {summaryCounts.totalNodes} total org nodes
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Active
          </p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-emerald-700">
            {summaryCounts.active}
          </p>
          <p className="mt-0.5 text-xs text-slate-500">Enabled for POS &amp; dispatch</p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Paused
          </p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-amber-700">
            {summaryCounts.paused}
          </p>
          <p className="mt-0.5 text-xs text-slate-500">Session access blocked</p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Sub-Dealers
          </p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-slate-900">
            {summaryCounts.subDealers}
          </p>
          <p className="mt-0.5 text-xs text-slate-500">Linked downstream counters</p>
        </div>
      </div>

      {statusFeedback && (
        <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900 shadow-sm">
          <span>{statusFeedback}</span>
          <button
            type="button"
            onClick={() => setStatusFeedback(null)}
            className="text-xs font-semibold text-emerald-700 hover:underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Filters Bar */}
      <div className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:grid-cols-2 lg:grid-cols-5">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search code, shop, phone, PAN..."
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
          <option value="SHOWROOM_HQ">Central Store HQ</option>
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

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-slate-900"
        >
          <option value="ALL">All Statuses</option>
          <option value="ACTIVE">Active Only</option>
          <option value="PAUSED">Paused Only</option>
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
              {paginatedOrgs.length === 0 ? (
                <tr>
                  <td
                    colSpan={canMutate ? 8 : 7}
                    className="px-6 py-10 text-center text-sm text-slate-500"
                  >
                    No organizations match your active filters.
                  </td>
                </tr>
              ) : (
                paginatedOrgs.map((org) => {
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
                          {prov
                            ? `${prov.code} • ${prov.name_en}`
                            : `P${org.province_id}`}
                        </p>
                        <p className="text-xs text-slate-500">
                          {loc?.name_en ?? org.address_detail ?? "—"}
                        </p>
                      </td>
                      <td className="px-4 py-3.5">
                        <p className="text-slate-800">{org.contact_person}</p>
                        <p className="text-xs text-slate-500">
                          {org.phone}
                          {org.pan_vat_number
                            ? ` • PAN ${org.pan_vat_number}`
                            : ""}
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

        {/* Pagination Footer */}
        <div className="flex flex-col gap-3 border-t border-slate-200 bg-slate-50 px-5 py-3 text-xs text-slate-600 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <span>
              Showing <strong className="text-slate-900">{showingFrom}</strong>–
              <strong className="text-slate-900">{showingTo}</strong> of{" "}
              <strong className="text-slate-900">{filteredOrgs.length}</strong>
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

      {/* Create / Edit / Shop+Owner Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="mb-5 flex items-center justify-between border-b border-slate-100 pb-4">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  {modalMode === "node_edit" && editingOrg
                    ? `Edit ${editingOrg.name}`
                    : modalMode === "shop_with_owner"
                      ? isShopkeeper
                        ? "New Sub-Dealer + Owner Account"
                        : "1-Click New Shop + Owner Account"
                      : isShopkeeper
                        ? "Register Linked Sub-Dealer"
                        : "Register New Organization Node"}
                </h2>
                <p className="text-xs text-slate-500">
                  {modalMode === "shop_with_owner"
                    ? "Atomically creates the organization, owner Auth user, profile, and JWT claims."
                    : "Leave Org Code blank to auto-generate a collision-free code (e.g. SHP-BAG-XXXX)."}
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

            {displayMutationError && (
              <div className="mb-4 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{displayMutationError}</span>
              </div>
            )}

            <form
              key={modalInstanceKey}
              action={
                modalMode === "node_edit"
                  ? updateFormAction
                  : modalMode === "shop_with_owner"
                    ? shopOwnerFormAction
                    : createFormAction
              }
              onSubmitCapture={(e) => {
                if (modalMode === "node_edit") return;
                const inp = e.currentTarget.elements.namedItem(
                  "idempotencyKey"
                ) as HTMLInputElement | null;
                if (inp && !inp.value) {
                  const nextKey =
                    typeof crypto !== "undefined" &&
                    typeof crypto.randomUUID === "function"
                      ? crypto.randomUUID()
                      : `org-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
                  inp.value = nextKey;
                  setOrgFormIdemKey(nextKey);
                }
              }}
              className="space-y-4"
            >
              {editingOrg && (
                <input type="hidden" name="id" value={editingOrg.id} />
              )}
              {modalMode !== "node_edit" && (
                <input
                  type="hidden"
                  name="idempotencyKey"
                  value={orgFormIdemKey}
                />
              )}

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
                    Org Code {editingOrg ? "" : "(Auto if blank)"}
                  </label>
                  <input
                    name="code"
                    required={Boolean(editingOrg)}
                    readOnly={Boolean(editingOrg)}
                    defaultValue={editingOrg?.code ?? ""}
                    placeholder="Auto-generated e.g. SHP-BAG-7K4M"
                    className={cn(
                      "w-full rounded-lg border border-slate-300 px-3 py-2 text-sm uppercase outline-none focus:border-slate-900",
                      editingOrg && "bg-slate-100 text-slate-500"
                    )}
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
                    Shop / Organization Name *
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
                    onChange={(e) => {
                      const nextType = e.target.value as
                        | "REGIONAL_WAREHOUSE"
                        | "SHOPKEEPER"
                        | "SUB_DEALER";
                      setFormOrgType(nextType);
                      if (nextType !== "SUB_DEALER" && hqOrg) {
                        setFormParentOrgId(hqOrg.id);
                      }
                    }}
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
                    <OrgCombobox
                      name="parentOrgId"
                      options={parentComboboxOptions}
                      value={formParentOrgId}
                      onChange={setFormParentOrgId}
                      placeholder="Select Parent Org (default HQ)"
                    />
                  )}
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
                    Province (Nepal) *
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
                    Contact Person *
                  </label>
                  <input
                    name="contactPerson"
                    required
                    defaultValue={editingOrg?.contact_person ?? ""}
                    placeholder="Full Name"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-900"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
                    Phone *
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

              {modalMode === "shop_with_owner" && (
                <div className="space-y-3 rounded-xl border border-emerald-200 bg-emerald-50/50 p-4">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-emerald-800">
                    <UserPlus className="h-4 w-4" />
                    Owner Login Credentials (Created Together)
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
                        Owner Full Name (Optional if same)
                      </label>
                      <input
                        name="ownerFullName"
                        placeholder="Defaults to Contact Person"
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-slate-900"
                      />
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
                        Owner Login Email *
                      </label>
                      <input
                        name="ownerEmail"
                        type="email"
                        required
                        placeholder="owner@company.com"
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-slate-900"
                      />
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
                        Password (Min 8 chars) *
                      </label>
                      <input
                        name="ownerPassword"
                        type="password"
                        required
                        minLength={8}
                        placeholder="Min 8 characters"
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-slate-900"
                      />
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
                        Offline POS PIN (4–6 digits) *
                      </label>
                      <input
                        name="offlinePin"
                        type="password"
                        inputMode="numeric"
                        pattern="[0-9]{4,6}"
                        maxLength={6}
                        required
                        placeholder="e.g. 2083"
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-slate-900"
                      />
                    </div>
                  </div>
                </div>
              )}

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
                    : modalMode === "node_edit"
                      ? "Save Changes"
                      : modalMode === "shop_with_owner"
                        ? "Create Shop & Owner Login"
                        : "Create Organization"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Bulk CSV Import Modal */}
      {csvModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="mb-4 flex items-center justify-between border-b border-slate-100 pb-4">
              <div>
                <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900">
                  <FileSpreadsheet className="h-5 w-5 text-emerald-600" />
                  Bulk CSV Shop Onboarding
                </h2>
                <p className="text-xs text-slate-500">
                  Upload or paste CSV to batch-register dozens or hundreds of
                  shops with auto-generated codes and optional owner logins.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCsvModalOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
              <div className="space-y-1">
                <p className="font-semibold text-slate-800">
                  CSV Headers (province_code: KOS, MAD, BAG, GAN, LUM, KAR, SUD or 1–7)
                </p>
                <p className="font-mono text-[11px] text-slate-600 break-all">
                  name,province_code,contact_person,phone,pan_vat,address,settlement_mode,credit_limit,owner_email,owner_password,offline_pin
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleDownloadSampleCsv}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-100"
                >
                  <Download className="h-3.5 w-3.5" />
                  Sample CSV
                </button>
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-100">
                  <Upload className="h-3.5 w-3.5" />
                  Upload .csv
                  <input
                    type="file"
                    accept=".csv,text/csv"
                    onChange={handleCsvFileUpload}
                    className="hidden"
                  />
                </label>
              </div>
            </div>

            <textarea
              value={csvText}
              onChange={(e) => {
                setCsvText(e.target.value);
                setCsvParseError(null);
              }}
              rows={8}
              placeholder={SAMPLE_CSV}
              className="w-full rounded-xl border border-slate-300 bg-white p-3 font-mono text-xs text-slate-900 outline-none focus:border-slate-900"
            />

            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-slate-500">
                {parsedCsvPreview && !parsedCsvPreview.parseError
                  ? `Ready to import ${parsedCsvPreview.rows.length} shop row(s).`
                  : "Leave owner_email blank if you only want to register the shop organization."}
              </span>
              {(csvParseError || parsedCsvPreview?.parseError) && (
                <span className="font-semibold text-red-600">
                  {csvParseError ?? parsedCsvPreview?.parseError}
                </span>
              )}
            </div>

            {csvResult && (
              <div className="mt-4 space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
                {csvResult.error && (
                  <p className="text-sm font-semibold text-red-700">
                    {csvResult.error}
                  </p>
                )}
                <div className="flex flex-wrap items-center gap-3 text-xs font-semibold">
                  <span className="rounded-md bg-slate-200 px-2.5 py-1 text-slate-800">
                    Total: {csvResult.totalRows}
                  </span>
                  <span className="rounded-md bg-emerald-100 px-2.5 py-1 text-emerald-800">
                    Created: {csvResult.createdCount}
                  </span>
                  <span className="rounded-md bg-red-100 px-2.5 py-1 text-red-800">
                    Failed: {csvResult.failedCount}
                  </span>
                </div>

                {csvResult.results.length > 0 && (
                  <div className="max-h-56 overflow-y-auto rounded-lg border border-slate-200 bg-white">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase text-slate-500">
                        <tr>
                          <th className="px-3 py-2">#</th>
                          <th className="px-3 py-2">Shop</th>
                          <th className="px-3 py-2">Code</th>
                          <th className="px-3 py-2">Status</th>
                          <th className="px-3 py-2">Message</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {csvResult.results.map((r) => (
                          <tr key={`${r.rowNumber}-${r.name}`}>
                            <td className="px-3 py-2 tabular-nums text-slate-500">
                              {r.rowNumber}
                            </td>
                            <td className="px-3 py-2 font-medium text-slate-900">
                              {r.name}
                            </td>
                            <td className="px-3 py-2 font-mono text-slate-600">
                              {r.code ?? "—"}
                            </td>
                            <td className="px-3 py-2">
                              {r.status === "CREATED" ? (
                                <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                                  <CheckCircle2 className="h-3.5 w-3.5" />
                                  Created
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 font-semibold text-red-700">
                                  <AlertCircle className="h-3.5 w-3.5" />
                                  Failed
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-2 text-slate-600">
                              {r.message}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            <div className="mt-5 flex items-center justify-end gap-3 border-t border-slate-100 pt-4">
              <button
                type="button"
                onClick={() => setCsvModalOpen(false)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Close
              </button>
              <button
                type="button"
                disabled={isCsvPending || !csvText.trim()}
                onClick={handleRunBulkImport}
                className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-5 py-2 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <FileSpreadsheet className="h-4 w-4" />
                {isCsvPending
                  ? "Importing Shops..."
                  : `Import ${parsedCsvPreview?.rows.length ?? 0} Shops`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
