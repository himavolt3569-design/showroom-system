"use client";

import { Camera, CircleAlert, PackageMinus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition, type ReactNode } from "react";
import { shrinkPhoto } from "@/components/photo-picker";
import { Select } from "@/components/select";
import { formatDay, type Dates } from "@/lib/dates";
import { parseDay } from "@/lib/expiry";
import { fill, type Messages } from "@/lib/i18n";
import { WRITE_OFF_REASONS, checkWriteOff, type WriteOffProblem } from "@/lib/write-off-rules";
import type { WriteOffPile } from "@/lib/write-offs";
import { primaryButton } from "../../../settings/staff/staff-ui";
import { qtyText } from "../../stock/stock-ui";
import { askWriteOff, type AskFail } from "../actions";

// The New write-off form (T14). Copies the Stock page's form (place, item →
// pile, quantity, reason, note), plus a photo that is made small in the
// browser before it is sent (like product photos). On a phone the photo
// button opens the camera.

type Text = Messages["writeOffs"];
type StockText = Messages["stock"];
export type WriteOffStart = { placeId: string; pile: string; reason: string };
type Problem = WriteOffProblem | "badPhoto";

const input =
  "h-12 w-full rounded-control border border-input-border bg-surface px-4 text-body text-charcoal aria-invalid:border-danger md:h-11";

const pileKey = (p: Pick<WriteOffPile, "variantId" | "batchId">) => `${p.variantId}|${p.batchId ?? "none"}`;

export function WriteOffForm({ places, piles, start, isAdmin, dates, text, stock }: {
  places: { id: string; name: string }[];
  piles: WriteOffPile[];
  start: WriteOffStart;
  isAdmin: boolean;
  dates: Dates;
  text: Text;
  stock: StockText;
}) {
  const router = useRouter();
  const id = useId();
  const field = (name: string) => `${id}-${name}`;
  const [placeId, setPlaceId] = useState(start.placeId);
  const [pick, setPick] = useState(start.pile);
  const [qty, setQty] = useState("");
  const [reason, setReason] = useState(start.reason);
  const [note, setNote] = useState("");
  const [photo, setPhoto] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  // While a photo is being made small, sending waits (else it would go without one).
  const [reading, setReading] = useState(false);
  const [problems, setProblems] = useState<Problem[]>([]);
  const [failure, setFailure] = useState<string | null>(null);
  const [pending, startSaving] = useTransition();

  const here = piles.filter((p) => p.placeId === placeId && p.available > 0);
  const pile = here.find((p) => pileKey(p) === pick) ?? null;
  const has = (...p: Problem[]) => p.some((x) => problems.includes(x)) || undefined;
  const clear = () => {
    setProblems([]);
    setFailure(null);
  };

  const pileLabel = (p: WriteOffPile) => {
    const name = `${p.productName} · ${p.size ?? text.oneSize}`;
    const amount = qtyText(p.available, p.unit, stock);
    if (!p.batchId) return fill(text.pileNoBatch, { name, qty: amount });
    const day = p.expiresOn ? parseDay(p.expiresOn) : null;
    return fill(text.pileBatch, { name, batch: day ? `${p.batchNo} (${formatDay(day, dates)})` : (p.batchNo ?? ""), qty: amount });
  };

  async function onPhoto(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    clear();
    setReading(true);
    try {
      const small = await shrinkPhoto(file);
      setPhoto(small);
      setPreview(URL.createObjectURL(small));
    } catch {
      // Couldn't read it as a picture: send it as it is and let the server say no.
      setPhoto(file);
      setPreview(null);
    } finally {
      setReading(false);
    }
  }

  function failText(reasonKey: AskFail, have?: number): string {
    if (reasonKey === "notEnough") {
      return fill(text.fails.notEnough, { qty: pile && have !== undefined && !Number.isNaN(have) ? qtyText(have, pile.unit, stock) : "—" });
    }
    return text.fails[reasonKey];
  }

  function submit() {
    const [variantId, batch] = pick ? pick.split("|") : ["", ""];
    const form = { locationId: placeId, variantId, pile: batch ?? "", qty, reason, note };
    const check = checkWriteOff(form, { available: pile?.available, hasPhoto: Boolean(photo) });
    if (!check.ok) {
      setProblems(check.problems);
      setFailure(check.problems.map((p) => text.problems[p]).join(" "));
      return;
    }
    const data = new FormData();
    for (const [key, value] of Object.entries(form)) data.set(key, value);
    data.set("photo", photo!);
    startSaving(async () => {
      const result = await askWriteOff(data);
      if (result.ok) {
        router.push(`/inventory/write-offs/${result.id}`);
        return;
      }
      setProblems(result.problems);
      setFailure(result.reason ? failText(result.reason, result.have) : result.problems.map((p) => text.problems[p]).join(" "));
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
              clear();
              setPlaceId(value);
              setPick("");
            }}
            invalid={has("noPlace")}
          />
        </Field>
      )}

      <Field id={field("item")} label={text.item} hint={here.length === 0 ? text.nothingHere : undefined} className="sm:col-span-2 lg:col-span-3">
        <Select
          id={field("item")}
          options={here.map((p) => ({ value: pileKey(p), label: pileLabel(p), photo: p.photoUrl }))}
          value={pick}
          onChange={(value) => {
            clear();
            setPick(value);
          }}
          placeholder={text.pickItem}
          invalid={has("noSize", "noPile")}
          disabled={here.length === 0}
        />
      </Field>

      <Field
        id={field("qty")}
        label={fill(text.qty, { unit: pile ? stock.unitMany[pile.unit] : stock.unitMany.piece })}
        hint={pile ? [fill(text.qtyHint, { qty: qtyText(pile.available, pile.unit, stock) }), pile.waiting > 0 ? fill(text.qtyWaiting, { qty: qtyText(pile.waiting, pile.unit, stock) }) : ""].filter(Boolean).join(" ") : undefined}
      >
        <input id={field("qty")} inputMode="numeric" autoComplete="off" value={qty}
          onChange={(e) => { clear(); setQty(e.target.value); }} aria-invalid={has("badQty", "notEnough")} className={input} />
      </Field>

      <Field id={field("reason")} label={text.reason}>
        <Select
          id={field("reason")}
          options={WRITE_OFF_REASONS.map((r) => ({ value: r, label: text.reasons[r] }))}
          value={reason}
          onChange={(value) => { clear(); setReason(value); }}
          placeholder={text.pickReason}
          invalid={has("noReason")}
        />
      </Field>

      <Field id={field("note")} label={text.note} hint={text.noteHint} className="sm:col-span-2">
        <input id={field("note")} autoComplete="off" maxLength={300} value={note}
          onChange={(e) => { clear(); setNote(e.target.value); }} aria-invalid={has("needNote", "badNote")} className={input} />
      </Field>

      <div className="flex flex-col gap-1.5 sm:col-span-2 lg:col-span-4">
        <span className="text-label">{text.photo}</span>
        <div className="flex flex-wrap items-center gap-4">
          {preview ? (
            // A local preview (blob:): not for next/image.
            // eslint-disable-next-line @next/next/no-img-element
            <img src={preview} alt="" className="h-32 w-44 rounded-control bg-surface-muted object-cover" />
          ) : (
            <span aria-hidden="true" className={`flex h-32 w-44 items-center justify-center rounded-control border-2 border-dashed ${has("noPhoto", "badPhoto") ? "border-danger text-danger" : "border-divider text-green"}`}>
              <Camera size={32} strokeWidth={1.7} />
            </span>
          )}
          <div>
            <label
              htmlFor={field("photo")}
              className={`inline-flex h-11 cursor-pointer items-center gap-2 rounded-control border px-4 text-body-sm font-semibold hover:bg-green-tint has-focus-visible:outline-2 has-focus-visible:outline-green ${has("noPhoto", "badPhoto") ? "border-danger text-danger" : "border-green text-green"}`}
            >
              <Camera size={18} strokeWidth={1.9} aria-hidden="true" />
              {preview || photo ? text.photoChange : text.photoAdd}
              <input
                id={field("photo")}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                capture="environment"
                onChange={onPhoto}
                aria-invalid={has("noPhoto", "badPhoto")}
                className="sr-only"
              />
            </label>
            <p className="mt-1 text-caption text-text-muted">{text.photoHint}</p>
          </div>
        </div>
      </div>

      <div className="flex items-end sm:col-span-2 lg:col-span-4">
        <button type="submit" disabled={pending || reading} className={primaryButton}>
          <PackageMinus size={19} strokeWidth={2} aria-hidden="true" />
          {pending ? text.sending : isAdmin ? text.sendAdmin : text.send}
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
