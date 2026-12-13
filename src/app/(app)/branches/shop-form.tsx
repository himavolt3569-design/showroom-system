"use client";

import { Check, CircleAlert, CircleCheck, LocateFixed } from "lucide-react";
import Link from "next/link";
import { startTransition, useActionState, useId, useState } from "react";
import { More } from "@/components/more";
import { PlaceSearch } from "@/components/place-search";
import { SpotMap } from "@/components/spot-map";
import type { Lang, Messages } from "@/lib/i18n";
import type { Shop } from "@/lib/shops";
import { parseSpot, spotText, type ShopKind } from "@/lib/validation/shop";
import { ProductPhoto } from "../inventory/products/product-photo";
import { primaryButton, secondaryButton } from "../settings/staff/staff-ui";
import { saveShop, type ShopFormProblem, type ShopFormState } from "./actions";
import { KIND_ICON, KindLabel } from "./shop-ui";

// Add and edit a branch (T28). Copies the Branches drawings (T26): what most
// people fill in is in front, the rest is under "More". Nothing is picked as
// the type at first, because it can't be changed after saving.

const input =
  "h-12 w-full rounded-control border border-input-border bg-surface px-4 text-body text-charcoal aria-invalid:border-danger md:h-11";

export function ShopForm({ shop, isAdmin, photoFailed = false, lang, text, catalogText }: {
  /** Left out: add a new one. */
  shop?: Shop;
  isAdmin: boolean;
  /** The branch was just added, but its photo wasn't saved. */
  photoFailed?: boolean;
  lang: Lang; text: Messages["branches"]; catalogText: Messages["catalog"];
}) {
  const [picked, setPicked] = useState<{ file: File; url: string } | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [state, formAction, pending] = useActionState<ShopFormState, FormData>(
    async (previous, formData) => {
      if (picked) formData.set("photo", picked.file);
      const next = await saveShop(previous, formData);
      // Saved: the page now shows the stored photo, and the next Save mustn't send it again.
      if (next.status === "saved") setPicked(null);
      return next;
    },
    photoFailed ? { status: "invalid", problems: ["photoFailed"] } : { status: "idle" },
  );
  // Only Super Admin adds an own showroom, so anyone else has nothing to pick.
  const fixedKind = shop?.kind ?? (isAdmin ? null : "external");
  const [kind, setKind] = useState<ShopKind | null>(fixedKind);
  const [spot, setSpot] = useState(shop?.spot ? spotText(shop.spot) : "");
  const [locating, setLocating] = useState(false);
  const [noLocation, setNoLocation] = useState(false);
  const id = useId();

  const problems = state.status === "invalid" ? state.problems : [];
  const has = (...some: ShopFormProblem[]) => some.some((p) => problems.includes(p)) || undefined;
  const needed = kind !== "showroom";
  const label = (field: string, name: string, optional = true) => (
    <label htmlFor={`${id}-${field}`} className="text-label">
      {name} {optional && <span className="font-normal text-text-muted">({text.optional})</span>}
    </label>
  );

  function locate() {
    setNoLocation(false);
    const failed = () => {
      setLocating(false);
      setNoLocation(true);
    };
    if (!navigator.geolocation) return failed();
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setLocating(false);
        setSpot(spotText({ lat: Number(coords.latitude.toFixed(6)), lng: Number(coords.longitude.toFixed(6)) }));
      },
      failed,
      { enableHighAccuracy: true, timeout: 15_000 },
    );
  }

  return (
    <form
      noValidate
      action={formAction}
      // React empties a form after its action; stopping that keeps what was typed when something is wrong.
      onSubmit={(event) => {
        event.preventDefault();
        const formData = new FormData(event.currentTarget);
        startTransition(() => formAction(formData));
      }}
      className="rounded-card bg-surface p-5 shadow-card md:p-6"
    >
      {shop && <input type="hidden" name="id" value={shop.id} />}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {fixedKind ? (
          <div className="sm:col-span-2">
            <p className="text-label">{text.kind}</p>
            <p className="mt-1.5 text-body font-medium"><KindLabel kind={fixedKind} text={text} /></p>
            <input type="hidden" name="kind" value={fixedKind} />
          </div>
        ) : (
          <fieldset aria-describedby={`${id}-kindFixed`} className="sm:col-span-2">
            <legend className="text-label">{text.kind}</legend>
            <div className="mt-1.5 grid grid-cols-1 gap-3 sm:grid-cols-2">
              {(["showroom", "external"] as const).map((k) => {
                const Icon = KIND_ICON[k];
                const on = kind === k;
                return (
                  <label
                    key={k}
                    className={`relative flex min-h-16 cursor-pointer items-center gap-3.5 rounded-card border-2 px-4 py-3 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-green ${on ? "border-green bg-green-tint" : `bg-surface hover:bg-green-tint/40 ${has("badKind") ? "border-danger" : "border-input-border"}`}`}
                  >
                    <input type="radio" name="kind" value={k} checked={on} onChange={() => setKind(k)} className="sr-only" />
                    <Icon size={26} strokeWidth={1.8} aria-hidden="true" className={`shrink-0 ${on ? "text-green" : "text-text-muted"}`} />
                    <span className="min-w-0 pr-6">
                      <span className="block text-body font-semibold">{text.kinds[k]}</span>
                      <span className="block text-caption text-text-muted">{text.kindHints[k]}</span>
                    </span>
                    {on && (
                      <span aria-hidden="true" className="absolute top-2.5 right-2.5 flex size-5 items-center justify-center rounded-full bg-green text-white">
                        <Check size={13} strokeWidth={3} />
                      </span>
                    )}
                  </label>
                );
              })}
            </div>
            <p id={`${id}-kindFixed`} className="mt-1.5 text-caption text-text-muted">{text.kindFixed}</p>
          </fieldset>
        )}

        <div className="flex flex-col gap-1.5 sm:col-span-2">
          {label("name", text.name, false)}
          <input id={`${id}-name`} name="name" autoComplete="off" required maxLength={60}
            defaultValue={shop?.name} aria-invalid={has("badName", "nameTaken")} className={input} />
        </div>
        <div className="flex flex-col gap-1.5">
          {label("contactName", kind ? (kind === "external" ? text.owner : text.manager) : text.colContact, !needed)}
          <input id={`${id}-contactName`} name="contactName" autoComplete="off" required={needed} maxLength={100}
            defaultValue={shop?.contactName ?? ""} aria-invalid={has("badContact", "needContact")} className={input} />
        </div>
        <div className="flex flex-col gap-1.5">
          {label("phone", text.phone, !needed)}
          <input id={`${id}-phone`} name="phone" type="tel" inputMode="tel" autoComplete="off" required={needed}
            defaultValue={shop?.phone ?? ""} aria-invalid={has("badPhone", "needPhone")} className={input} />
        </div>
        <div className="flex flex-col gap-1.5 sm:col-span-2">
          {label("address", text.address)}
          <input id={`${id}-address`} name="address" autoComplete="off" maxLength={200}
            defaultValue={shop?.address ?? ""} aria-invalid={has("badAddress")} className={input} />
        </div>
      </div>

      <More label={text.more} open={Boolean(has("badPhoto", "photoFailed", "badPanVat", "badSpot", "badNote"))}>
        <ProductPhoto
          name={shop?.name ?? text.newTitle}
          photoUrl={picked?.url ?? shop?.photoUrl ?? null}
          credit={null}
          hint={text.photoHint}
          onUpload={async (file) => {
            setPicked({ file, url: URL.createObjectURL(file) });
            return null;
          }}
          onRemove={picked ? async () => {
            setPicked(null);
            return null;
          } : undefined}
          onBusy={setPreparing}
          text={text}
          catalogText={catalogText}
        />
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            {label("panVat", text.panVat)}
            <input id={`${id}-panVat`} name="panVat" inputMode="numeric" autoComplete="off" maxLength={9}
              defaultValue={shop?.panVat ?? ""} aria-invalid={has("badPanVat")} aria-describedby={`${id}-panVatHint`} className={input} />
            <p id={`${id}-panVatHint`} className="text-caption text-text-muted">{text.panVatHint}</p>
          </div>
          <div className="flex flex-col gap-1.5">
            {label("spot", text.spot)}
            <div className="flex flex-col gap-2 lg:flex-row">
              <input id={`${id}-spot`} name="spot" autoComplete="off" maxLength={60} placeholder="27.7172, 85.3240"
                value={spot} onChange={(event) => setSpot(event.target.value)}
                aria-invalid={has("badSpot")} aria-describedby={`${id}-spotHint`} className={`${input} min-w-0 lg:flex-1`} />
              <button type="button" onClick={locate} disabled={locating} className={`${secondaryButton} shrink-0 whitespace-nowrap md:h-11`}>
                <LocateFixed size={18} strokeWidth={1.9} aria-hidden="true" />
                {locating ? text.locating : text.useLocation}
              </button>
            </div>
            <p id={`${id}-spotHint`} className="text-caption text-text-muted">{text.spotHint}</p>
            {noLocation && <p role="alert" className="text-body-sm text-danger">{text.noLocation}</p>}
          </div>
          <div className="flex flex-col gap-2 sm:col-span-2">
            <PlaceSearch onPick={(at) => setSpot(spotText(at))} lang={lang} text={text} />
            <SpotMap spot={parseSpot(spot)} onPick={(at) => setSpot(spotText(at))} label={text.map} />
          </div>
          <div className="flex flex-col gap-1.5 sm:col-span-2">
            {label("note", text.note)}
            <input id={`${id}-note`} name="note" autoComplete="off" maxLength={300}
              defaultValue={shop?.note ?? ""} aria-invalid={has("badNote")} className={input} />
          </div>
        </div>
      </More>

      {problems.length > 0 && (
        <div role="alert" className="mt-4 flex gap-2.5 rounded-control bg-danger-bg px-4 py-3 text-body-sm text-danger">
          <CircleAlert size={20} strokeWidth={1.9} aria-hidden="true" className="mt-px shrink-0" />
          <ul>{problems.map((p) => <li key={p}>{text.problems[p]}</li>)}</ul>
        </div>
      )}
      {state.status === "saved" && !pending && (
        <p role="status" className="mt-4 flex items-center gap-2 text-body-sm text-good">
          <CircleCheck size={18} strokeWidth={2} aria-hidden="true" />
          {text.saved}
        </p>
      )}

      <div className="mt-5 flex flex-wrap gap-3">
        <button type="submit" disabled={pending || preparing} className={primaryButton}>
          {shop ? (pending ? text.saving : text.save) : pending ? text.creating : text.create}
        </button>
        <Link href={shop ? `/branches/${shop.id}` : "/branches"} className={secondaryButton}>{text.cancel}</Link>
      </div>
    </form>
  );
}
