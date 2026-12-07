"use client";

import { useActionState, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowLeft,
  Building2,
  KeyRound,
  Lock,
  MapPin,
  Store,
  UserCheck,
} from "lucide-react";
import {
  registerShopAccountAction,
  type AuthActionState,
} from "@/app/actions/auth";
import type { PublicParentOrgOption } from "@/app/register/page";
import {
  OrgCombobox,
  type OrgComboboxOption,
} from "@/components/ui/OrgCombobox";
import { ORG_TYPE_LABELS } from "@/lib/nepal";
import type { LocationRow, ProvinceRow } from "@/types/database";

interface RegisterShopFormProps {
  provinces: ProvinceRow[];
  locations: LocationRow[];
  parentOrgs: PublicParentOrgOption[];
  defaultParentId: string;
}

const initialState: AuthActionState = {};

export function RegisterShopForm({
  provinces,
  locations,
  parentOrgs,
  defaultParentId,
}: RegisterShopFormProps) {
  const [state, formAction, isPending] = useActionState(
    registerShopAccountAction,
    initialState
  );

  const [provinceId, setProvinceId] = useState<number>(3);
  const [locationId, setLocationId] = useState<string>("");
  const [parentOrgId, setParentOrgId] = useState<string>(defaultParentId);
  const [regIdemKey, setRegIdemKey] = useState<string>("");

  const filteredLocations = useMemo(
    () => locations.filter((l) => l.province_id === provinceId),
    [locations, provinceId]
  );

  const provinceMap = useMemo(
    () => new Map(provinces.map((p) => [p.id, p])),
    [provinces]
  );

  const parentOptions: OrgComboboxOption[] = useMemo(
    () =>
      parentOrgs.map((org) => {
        const prov = provinceMap.get(org.province_id);
        return {
          id: org.id,
          code: org.code,
          name: org.name,
          subtitle: prov ? `${prov.code} • ${prov.name_en}` : undefined,
          badge: ORG_TYPE_LABELS[org.org_type],
        };
      }),
    [parentOrgs, provinceMap]
  );

  function handleProvinceChange(nextProvinceId: number) {
    setProvinceId(nextProvinceId);
    setLocationId("");
  }

  return (
    <div className="w-full max-w-2xl">
      <div className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-xl shadow-slate-900/[0.04] sm:p-8">
        <div className="mb-6 flex flex-col gap-3 border-b border-slate-100 pb-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-slate-900 text-white shadow-sm">
              <Store className="h-6 w-6 text-emerald-400" />
            </div>
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">
                Multi-Shop Onboarding • Nepal
              </p>
              <h1 className="text-xl font-bold tracking-tight text-slate-900">
                Register New Shop Account
              </h1>
            </div>
          </div>

          <Link
            href="/login"
            className="inline-flex items-center gap-1.5 self-start rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 sm:self-auto"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Sign In
          </Link>
        </div>

        <p className="mb-5 text-xs leading-relaxed text-slate-500">
          Create your shop organization, auto-generated Shop Code{" "}
          <span className="font-mono font-semibold text-slate-700">
            SHP-PROV-XXXX
          </span>
          , owner login, and Offline POS PIN in one step.
        </p>

        {state.error && (
          <div className="mb-5 flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm text-red-700">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{state.error}</span>
          </div>
        )}

        <form
          action={formAction}
          onSubmitCapture={(e) => {
            const inp = e.currentTarget.elements.namedItem(
              "idempotencyKey"
            ) as HTMLInputElement | null;
            if (inp && !inp.value) {
              const nextKey =
                typeof crypto !== "undefined" &&
                typeof crypto.randomUUID === "function"
                  ? crypto.randomUUID()
                  : `reg-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
              inp.value = nextKey;
              setRegIdemKey(nextKey);
            }
          }}
          className="space-y-6"
        >
          <input type="hidden" name="idempotencyKey" value={regIdemKey} />
          {/* Section 1: Shop Identity & Location */}
          <div className="space-y-4">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-500">
              <Building2 className="h-3.5 w-3.5 text-emerald-600" />
              1. Shop Details &amp; Location
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label
                  htmlFor="shopName"
                  className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-600"
                >
                  Shop / Business Name *
                </label>
                <input
                  id="shopName"
                  name="shopName"
                  type="text"
                  required
                  placeholder="e.g. Himalayan General Store"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none transition focus:border-slate-900 focus:ring-2 focus:ring-slate-900/10"
                />
              </div>

              <div>
                <label
                  htmlFor="provinceId"
                  className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-600"
                >
                  Nepal Province (1–7) *
                </label>
                <select
                  id="provinceId"
                  name="provinceId"
                  value={provinceId}
                  onChange={(e) => handleProvinceChange(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none transition focus:border-slate-900 focus:ring-2 focus:ring-slate-900/10"
                >
                  {provinces.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.id}. {p.name_en} ({p.code})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="locationId"
                  className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-600"
                >
                  District / Municipality (Optional)
                </label>
                <select
                  id="locationId"
                  name="locationId"
                  value={locationId}
                  onChange={(e) => setLocationId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none transition focus:border-slate-900 focus:ring-2 focus:ring-slate-900/10"
                >
                  <option value="">Select Location (Optional)</option>
                  {filteredLocations.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name_en} ({l.location_type})
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-2">
                <label
                  htmlFor="addressDetail"
                  className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-600"
                >
                  Shop Address *
                </label>
                <div className="relative">
                  <MapPin className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
                  <input
                    id="addressDetail"
                    name="addressDetail"
                    type="text"
                    required
                    placeholder="Street, Ward No., City"
                    className="w-full rounded-lg border border-slate-300 bg-white py-2.5 pl-9 pr-3.5 text-sm text-slate-900 outline-none transition focus:border-slate-900 focus:ring-2 focus:ring-slate-900/10"
                  />
                </div>
              </div>

              <div className="sm:col-span-2">
                <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-600">
                  Parent Store / Distributor (Optional)
                </label>
                <OrgCombobox
                  name="parentOrgId"
                  options={parentOptions}
                  value={parentOrgId}
                  onChange={setParentOrgId}
                  placeholder="Default: Central Store HQ (SRA-HQ-001)"
                />
                <p className="mt-1 text-[11px] text-slate-400">
                  Leave default Central Store HQ (SRA-HQ-001) unless linking
                  under a specific regional warehouse or shop.
                </p>
              </div>
            </div>
          </div>

          {/* Section 2: Owner & Contact Details */}
          <div className="space-y-4 border-t border-slate-100 pt-5">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-500">
              <UserCheck className="h-3.5 w-3.5 text-emerald-600" />
              2. Owner &amp; Tax Information
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <div>
                <label
                  htmlFor="contactPerson"
                  className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-600"
                >
                  Contact / Owner Name *
                </label>
                <input
                  id="contactPerson"
                  name="contactPerson"
                  type="text"
                  required
                  placeholder="Full Name"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none transition focus:border-slate-900 focus:ring-2 focus:ring-slate-900/10"
                />
              </div>

              <div>
                <label
                  htmlFor="phone"
                  className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-600"
                >
                  Mobile / Phone *
                </label>
                <input
                  id="phone"
                  name="phone"
                  type="tel"
                  required
                  placeholder="+977-98..."
                  className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none transition focus:border-slate-900 focus:ring-2 focus:ring-slate-900/10"
                />
              </div>

              <div>
                <label
                  htmlFor="panVatNumber"
                  className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-600"
                >
                  PAN / VAT (Optional)
                </label>
                <input
                  id="panVatNumber"
                  name="panVatNumber"
                  type="text"
                  maxLength={32}
                  placeholder="e.g. 601234567"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none transition focus:border-slate-900 focus:ring-2 focus:ring-slate-900/10"
                />
              </div>
            </div>
          </div>

          {/* Section 3: Account Credentials */}
          <div className="space-y-4 border-t border-slate-100 pt-5">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-500">
              <KeyRound className="h-3.5 w-3.5 text-emerald-600" />
              3. Login Credentials &amp; Offline POS PIN
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <div className="sm:col-span-1">
                <label
                  htmlFor="email"
                  className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-600"
                >
                  Owner Email *
                </label>
                <input
                  id="email"
                  name="email"
                  type="email"
                  required
                  autoComplete="email"
                  placeholder="owner@company.com"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none transition focus:border-slate-900 focus:ring-2 focus:ring-slate-900/10"
                />
              </div>

              <div className="sm:col-span-1">
                <label
                  htmlFor="password"
                  className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-600"
                >
                  Password (Min 8 chars) *
                </label>
                <input
                  id="password"
                  name="password"
                  type="password"
                  required
                  minLength={8}
                  autoComplete="new-password"
                  placeholder="Min 8 characters"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none transition focus:border-slate-900 focus:ring-2 focus:ring-slate-900/10"
                />
              </div>

              <div className="sm:col-span-1">
                <label
                  htmlFor="offlinePin"
                  className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-600"
                >
                  Offline POS PIN (4–6 digits) *
                </label>
                <input
                  id="offlinePin"
                  name="offlinePin"
                  type="password"
                  inputMode="numeric"
                  pattern="[0-9]{4,6}"
                  maxLength={6}
                  required
                  placeholder="e.g. 2083"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none transition focus:border-slate-900 focus:ring-2 focus:ring-slate-900/10"
                />
              </div>
            </div>
          </div>

          <button
            type="submit"
            disabled={isPending}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-3 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <Lock className="h-4 w-4" />
            {isPending
              ? "Creating Shop & Provisioning Login..."
              : "Create Shop Account & Enter ERP"}
          </button>
        </form>

        <div className="mt-5 flex flex-col items-center justify-between gap-2 border-t border-slate-100 pt-4 text-xs text-slate-500 sm:flex-row">
          <span>
            Already registered?{" "}
            <Link
              href="/login"
              className="font-semibold text-emerald-700 hover:underline"
            >
              Sign in to existing shop
            </Link>
          </span>
          <span>Wholesale Tier • NPR 5,00,000 Default Credit</span>
        </div>
      </div>
    </div>
  );
}
