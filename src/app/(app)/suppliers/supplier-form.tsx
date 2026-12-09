"use client";

import { CircleAlert, CircleCheck } from "lucide-react";
import Link from "next/link";
import { useActionState, useId } from "react";
import type { Messages } from "@/lib/i18n";
import type { SupplierForm as Values } from "@/lib/validation/purchase";
import { PhotoPicker } from "../settings/staff/staff-form";
import { primaryButton, secondaryButton } from "../settings/staff/staff-ui";
import type { SupplierFormProblem, SupplierFormState } from "./actions";

// Add and edit a supplier (T15). Copies the Staff form: fields on the left,
// round photo on the right. Only the name is needed (developer, 2026-12-09).

type Text = Messages["suppliers"];
type Action = (previous: SupplierFormState, formData: FormData) => Promise<SupplierFormState>;

const input =
  "h-12 w-full rounded-control border border-input-border bg-surface px-4 text-body text-charcoal aria-invalid:border-danger md:h-11";

const FIELD_PROBLEM: Record<keyof Values, SupplierFormProblem[]> = {
  name: ["badName", "nameTaken"],
  phone: ["badPhone"],
  address: ["badAddress"],
  panVat: ["badPanVat"],
  contactName: ["badContact"],
};

export function SupplierForm({ mode, action, values, photoUrl, text }: {
  mode: "new" | "edit"; action: Action; values?: Values; photoUrl?: string | null; text: Text;
}) {
  const [state, formAction, pending] = useActionState(action, { status: "idle" } as SupplierFormState);
  const id = useId();
  const shown = state.status === "invalid" ? state.values : values;
  const problems = state.status === "invalid" ? state.problems : [];
  const bad = (field: keyof Values) => FIELD_PROBLEM[field].some((p) => problems.includes(p)) || undefined;
  const label = (field: keyof Values, name: string, optional = true) => (
    <label htmlFor={`${id}-${field}`} className="text-label">
      {name} {optional && <span className="font-normal text-text-muted">({text.optional})</span>}
    </label>
  );

  return (
    <form action={formAction} noValidate className="rounded-card bg-surface p-5 shadow-card md:p-6">
      <h2 className="text-heading">{text.detailsTitle}</h2>

      <div className="mt-4 flex flex-col gap-5 md:flex-row-reverse md:items-start md:gap-8">
        <PhotoPicker text={text} photoUrl={photoUrl ?? null} invalid={problems.includes("badPhoto")} />

        <div className="grid flex-1 gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5 sm:col-span-2">
            {label("name", text.name, false)}
            <input id={`${id}-name`} name="name" autoComplete="off" required maxLength={100}
              defaultValue={shown?.name} aria-invalid={bad("name")} className={input} />
          </div>
          <div className="flex flex-col gap-1.5">
            {label("contactName", text.contactName)}
            <input id={`${id}-contactName`} name="contactName" autoComplete="off" maxLength={100}
              defaultValue={shown?.contactName} aria-invalid={bad("contactName")} className={input} />
          </div>
          <div className="flex flex-col gap-1.5">
            {label("phone", text.phone)}
            <input id={`${id}-phone`} name="phone" type="tel" inputMode="tel" autoComplete="off"
              defaultValue={shown?.phone} aria-invalid={bad("phone")} className={input} />
          </div>
          <div className="flex flex-col gap-1.5">
            {label("address", text.address)}
            <input id={`${id}-address`} name="address" autoComplete="off" maxLength={200}
              defaultValue={shown?.address} aria-invalid={bad("address")} className={input} />
          </div>
          <div className="flex flex-col gap-1.5">
            {label("panVat", text.panVat)}
            <input id={`${id}-panVat`} name="panVat" inputMode="numeric" autoComplete="off" maxLength={9}
              defaultValue={shown?.panVat} aria-invalid={bad("panVat")} className={input} />
            <p className="text-caption text-text-muted">{text.panVatHint}</p>
          </div>
        </div>
      </div>

      {problems.length > 0 && (
        <div role="alert" className="mt-4 flex gap-2.5 rounded-control bg-danger-bg px-4 py-3 text-body-sm text-danger">
          <CircleAlert size={20} strokeWidth={1.9} aria-hidden="true" className="mt-px shrink-0" />
          <ul>{problems.map((p) => <li key={p}>{p in text.problems ? text.problems[p as keyof Text["problems"]] : text.fails[p as keyof Text["fails"]]}</li>)}</ul>
        </div>
      )}
      {state.status === "saved" && (
        <p role="status" className="mt-4 flex items-center gap-2 text-body-sm text-good">
          <CircleCheck size={18} strokeWidth={2} aria-hidden="true" />
          {text.saved}
        </p>
      )}

      <div className="mt-5 flex flex-wrap gap-3">
        <button type="submit" disabled={pending} className={primaryButton}>
          {mode === "new" ? (pending ? text.creating : text.create) : pending ? text.saving : text.save}
        </button>
        {mode === "new" && <Link href="/suppliers" className={secondaryButton}>{text.cancel}</Link>}
      </div>
    </form>
  );
}
