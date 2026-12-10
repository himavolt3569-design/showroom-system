"use client";

import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import type { Messages } from "@/lib/i18n";
import type { Company } from "@/lib/sales";
import { primaryButton } from "./staff/staff-ui";
import { setCompanyDetails, type CompanyFail } from "./actions";

const input =
  "mt-1.5 h-12 w-full rounded-control border border-input-border bg-surface px-4 text-body aria-invalid:border-danger md:h-11";

/** Super Admin's company details for receipts (T23c): name, address, phone, PAN. */
export function CompanyDetailsForm({ company, text }: { company: Company; text: Messages["settings"] }) {
  const id = useId();
  const router = useRouter();
  const [values, setValues] = useState({ name: company.name ?? "", address: company.address ?? "", phone: company.phone ?? "", pan: company.pan ?? "" });
  const [result, setResult] = useState<{ ok: true } | { ok: false; reason: CompanyFail } | null>(null);
  const [pending, start] = useTransition();
  const panBad = values.pan.trim() !== "" && !/^[0-9]{9}$/.test(values.pan.trim());

  const field = (key: keyof typeof values, label: string, max: number, extra: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div>
      <label htmlFor={`${id}-${key}`} className="text-label">{label}</label>
      <input
        id={`${id}-${key}`}
        value={values[key]}
        maxLength={max}
        autoComplete="off"
        onChange={(e) => {
          setResult(null);
          setValues((v) => ({ ...v, [key]: e.target.value }));
        }}
        className={input}
        {...extra}
      />
    </div>
  );

  return (
    <form
      className="mt-3 grid gap-3 md:grid-cols-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (panBad) return;
        start(async () => {
          const r = await setCompanyDetails(values);
          setResult(r);
          if (r.ok) router.refresh();
        });
      }}
    >
      {field("name", text.companyName, 80)}
      {field("phone", text.companyPhone, 60, { type: "tel" })}
      <div className="md:col-span-2">{field("address", text.companyAddress, 160)}</div>
      {field("pan", text.companyPan, 9, { inputMode: "numeric", placeholder: text.companyPanHint, "aria-invalid": panBad || undefined })}
      <div className="flex items-end">
        <button type="submit" disabled={pending || panBad} className={primaryButton}>
          {pending ? text.companySaving : text.companySave}
        </button>
      </div>
      <p aria-live="polite" className="text-body-sm md:col-span-2">
        {panBad && <span className="text-danger">{text.companyBadPan}</span>}
        {!panBad && result?.ok && <span className="text-good">{text.companySaved}</span>}
        {!panBad && result && !result.ok && (
          <span className="text-danger">{result.reason === "badPan" ? text.companyBadPan : result.reason === "tooLong" ? text.companyTooLong : text.failed}</span>
        )}
      </p>
    </form>
  );
}
