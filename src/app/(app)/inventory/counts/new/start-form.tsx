"use client";

import { CircleAlert, ScanBarcode } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition, type ReactNode } from "react";
import { Select } from "@/components/select";
import { COUNT_NOTE_MAX } from "@/lib/count-rules";
import { fill, type Messages } from "@/lib/i18n";
import { primaryButton } from "../../../settings/staff/staff-ui";
import { startCount, type CountFail } from "../actions";

// The New count form (T18): copies the New write-off form's look.

type Text = Messages["counts"];

const input =
  "h-12 w-full rounded-control border border-input-border bg-surface px-4 text-body text-charcoal aria-invalid:border-danger md:h-11";

export function failText(text: Text, reason: CountFail, detail?: string): string {
  if (reason === "inOtherCount") return fill(text.fails.inOtherCount, { code: detail ?? "—" });
  return text.fails[reason];
}

export function StartCountForm({ places, categories, startPlace, text }: {
  places: { id: string; name: string }[];
  categories: { id: string; name: string; photoUrl: string | null }[];
  startPlace: string;
  text: Text;
}) {
  const router = useRouter();
  const id = useId();
  const field = (name: string) => `${id}-${name}`;
  const [placeId, setPlaceId] = useState(startPlace);
  const [categoryId, setCategoryId] = useState("");
  const [note, setNote] = useState("");
  const [failure, setFailure] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function submit() {
    setFailure(null);
    if (!placeId) {
      setFailure(text.fails.placeGone);
      return;
    }
    start(async () => {
      const result = await startCount({ placeId, categoryId, note });
      if (result.ok) {
        router.push(`/inventory/counts/${result.id}`);
        return;
      }
      setFailure(failText(text, result.reason, result.detail));
    });
  }

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
      className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4"
    >
      {places.length > 1 && (
        <Field id={field("place")} label={text.place}>
          <Select
            id={field("place")}
            options={places.map((p) => ({ value: p.id, label: p.name }))}
            value={placeId}
            onChange={(value) => {
              setFailure(null);
              setPlaceId(value);
            }}
          />
        </Field>
      )}

      <Field id={field("category")} label={text.category} hint={text.categoryHint}>
        <Select
          id={field("category")}
          options={[{ value: "", label: text.allItems }, ...categories.map((c) => ({ value: c.id, label: c.name, photo: c.photoUrl }))]}
          value={categoryId}
          onChange={(value) => {
            setFailure(null);
            setCategoryId(value);
          }}
        />
      </Field>

      <Field id={field("note")} label={text.note} hint={text.noteHint} className="sm:col-span-2">
        <input id={field("note")} autoComplete="off" maxLength={COUNT_NOTE_MAX} value={note}
          onChange={(e) => { setFailure(null); setNote(e.target.value); }} className={input} />
      </Field>

      <div className="flex items-end sm:col-span-2 lg:col-span-4">
        <button type="submit" disabled={pending} className={primaryButton}>
          <ScanBarcode size={19} strokeWidth={2} aria-hidden="true" />
          {pending ? text.starting : text.start}
        </button>
      </div>

      {failure && (
        <p role="alert" className="flex items-center gap-2 rounded-control bg-danger-bg px-4 py-3 text-body-sm text-danger sm:col-span-2 lg:col-span-4">
          <CircleAlert size={18} strokeWidth={2} aria-hidden="true" />
          {failure}
        </p>
      )}
    </form>
  );
}

function Field({ id, label, hint, className = "", children }: { id: string; label: string; hint?: string; className?: string; children: ReactNode }) {
  return (
    <div className={`flex flex-col gap-1.5 ${className}`}>
      <label htmlFor={id} className="text-label">{label}</label>
      {children}
      {hint && <p className="text-caption text-text-muted">{hint}</p>}
    </div>
  );
}
