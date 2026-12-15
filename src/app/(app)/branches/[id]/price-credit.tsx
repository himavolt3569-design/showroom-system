"use client";

import { Check, Lock, Pencil, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useRef, useState, useTransition } from "react";
import { formatRs } from "@/lib/format";
import { fill, type Messages } from "@/lib/i18n";
import { paisaToRs, paisaToText } from "@/lib/product-rules";
import { checkCredit, checkPct } from "@/lib/shop-bill-rules";
import type { Shop } from "@/lib/shops";
import { Note } from "../../inventory/categories/catalog-ui";
import { primaryButton } from "../../settings/staff/staff-ui";
import { saveShopCredit, saveShopPct, type ShopMoneyFail } from "./actions";

type Text = Messages["branches"];
type Money = Pick<Shop, "id" | "name" | "pricePct" | "creditOn" | "creditLimit" | "creditDays">;

const box = "flex h-12 items-center gap-2 rounded-control border border-input-border bg-surface px-4 has-aria-invalid:border-danger has-disabled:bg-surface-muted md:h-11";
const boxInput = "h-full w-full min-w-0 bg-transparent text-body outline-none disabled:text-text-muted";

/**
 * An external shop's "Price and credit" (T34), copying the drawing "One shop:
 * price and credit". Everyone who opens the page reads the card; the price
 * half changes with "Change prices", the credit half with "Manage shop credit".
 */
export function PriceCredit({ shop, normalPct, canPrice, canCredit, text }: {
  shop: Money; normalPct: number; canPrice: boolean; canCredit: boolean; text: Text;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [round, setRound] = useState(0);

  return (
    <section aria-labelledby="price-credit" className="rounded-card bg-surface p-4 shadow-card md:p-5">
      <div className="flex min-h-11 items-center justify-between gap-3">
        <h2 id="price-credit" className="text-heading">{text.priceCredit}</h2>
        {(canPrice || canCredit) && (
          <button
            type="button"
            onClick={() => {
              setRound((r) => r + 1); // a fresh form with the saved values each time
              dialog.current?.showModal();
            }}
            className="inline-flex h-11 items-center gap-2 rounded-control px-3 text-body-sm font-semibold text-green hover:bg-green-tint"
          >
            <Pencil size={17} strokeWidth={1.9} aria-hidden="true" />
            {text.change}
          </button>
        )}
      </div>
      <dl className="mt-1 text-body-sm">
        <div className="flex gap-3 border-b border-divider py-2.5">
          <dt className="w-28 shrink-0 text-text-muted">{text.pays}</dt>
          <dd className="min-w-0 flex-1">
            {shop.pricePct === null
              ? `${text.normalPrice}: ${fill(text.normalPriceNote, { pct: normalPct })}`
              : fill(text.ownPctValue, { pct: shop.pricePct })}
          </dd>
        </div>
        <div className="flex gap-3 py-2.5">
          <dt className="w-28 shrink-0 text-text-muted">{text.credit}</dt>
          <dd className="min-w-0 flex-1">
            {shop.creditOn && shop.creditLimit !== null
              ? fill(text.creditValue, { rs: formatRs(paisaToRs(shop.creditLimit)), days: shop.creditDays ?? 0 })
              : text.off}
          </dd>
        </div>
      </dl>
      <p className="text-caption text-text-muted">{text.setPriceNote}</p>
      <dialog
        ref={dialog}
        aria-labelledby="price-credit-title"
        className="m-auto max-h-[calc(100dvh-2rem)] w-[min(32.5rem,calc(100vw-2rem))] overflow-y-auto rounded-card bg-surface p-5 text-charcoal shadow-sheet backdrop:bg-charcoal/40 md:p-6"
      >
        <PriceCreditForm
          key={round}
          shop={shop}
          normalPct={normalPct}
          canPrice={canPrice}
          canCredit={canCredit}
          text={text}
          onClose={() => dialog.current?.close()}
        />
      </dialog>
    </section>
  );
}

function PriceCreditForm({ shop, normalPct, canPrice, canCredit, text, onClose }: {
  shop: Money; normalPct: number; canPrice: boolean; canCredit: boolean; text: Text; onClose: () => void;
}) {
  const id = useId();
  const router = useRouter();
  const [own, setOwn] = useState(shop.pricePct !== null);
  const [pct, setPct] = useState(shop.pricePct === null ? "" : String(shop.pricePct));
  const [creditOn, setCreditOn] = useState(shop.creditOn);
  const [limit, setLimit] = useState(paisaToText(shop.creditLimit));
  // First time on, the days start at 30 (spec, "Credit").
  const [days, setDays] = useState(String(shop.creditDays ?? 30));
  const [problem, setProblem] = useState<ShopMoneyFail | null>(null);
  const [pending, start] = useTransition();

  function save() {
    const newPct = own ? checkPct(pct) : null;
    if (canPrice && own && newPct === null) return setProblem("badPct");
    const credit = creditOn ? checkCredit(limit, days) : null;
    if (canCredit && creditOn && !credit) return setProblem("badCredit");

    const priceChanged = canPrice && newPct !== shop.pricePct;
    const creditChanged = canCredit && (creditOn !== shop.creditOn
      || (creditOn && (credit!.limit !== shop.creditLimit || credit!.days !== shop.creditDays)));
    setProblem(null);
    start(async () => {
      const results = [
        priceChanged ? await saveShopPct(shop.id, newPct) : null,
        creditChanged ? await saveShopCredit(shop.id, creditOn, credit?.limit ?? null, credit?.days ?? null) : null,
      ];
      const failed = results.find((r) => r && !r.ok);
      if (failed && !failed.ok) {
        setProblem(failed.reason);
        router.refresh();
        return;
      }
      onClose();
      router.refresh();
    });
  }

  const choice = (value: boolean, title: string, note: string) => (
    <label
      className={`flex items-start gap-3 rounded-control px-3.5 py-3 text-body-sm ${canPrice ? "cursor-pointer" : "cursor-not-allowed opacity-70"} ${
        own === value ? "border-2 border-green bg-green-tint" : "border border-input-border bg-surface"
      }`}
    >
      <input
        type="radio"
        name={`${id}-pays`}
        checked={own === value}
        disabled={!canPrice}
        onChange={() => {
          setProblem(null);
          setOwn(value);
        }}
        className="mt-0.5 size-5 shrink-0 accent-green"
      />
      <span>
        <b className="font-semibold">{title}</b>
        <br />
        <span className="text-text-muted">{note}</span>
      </span>
    </label>
  );

  return (
    <form
      noValidate
      className="flex flex-col gap-3.5"
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="price-credit-title" className="text-heading">{text.priceCredit}</h2>
          <p className="text-body-sm break-words text-text-muted">{shop.name}</p>
        </div>
        <button type="button" onClick={onClose} aria-label={text.close} className="flex size-11 shrink-0 items-center justify-center rounded-control bg-surface-muted">
          <X size={20} strokeWidth={1.9} aria-hidden="true" />
        </button>
      </div>

      <fieldset className="flex flex-col gap-2.5">
        <legend className="mb-2.5 text-body font-semibold">{text.pays}</legend>
        {choice(false, text.normalPrice, fill(text.normalPriceNote, { pct: normalPct }))}
        {choice(true, text.ownPct, text.ownPctNote)}
        {own && (
          <div className="w-44">
            <label htmlFor={`${id}-pct`} className="text-label">{text.ownPctLabel}</label>
            <div className={`mt-1.5 ${box}`}>
              <input
                id={`${id}-pct`}
                inputMode="decimal"
                autoComplete="off"
                value={pct}
                disabled={!canPrice}
                aria-invalid={problem === "badPct" || undefined}
                onChange={(e) => {
                  setProblem(null);
                  setPct(e.target.value);
                }}
                className={boxInput}
              />
              <span aria-hidden="true" className="text-body-sm text-text-muted">%</span>
            </div>
          </div>
        )}
        <p className="text-caption text-text-muted">{text.setPriceNote}</p>
        {!canPrice && <Locked text={text.priceLocked} />}
      </fieldset>

      <div className="flex items-center justify-between gap-3 border-t border-divider pt-3.5">
        <div className="min-w-0">
          <h3 id={`${id}-credit`} className="text-body font-semibold">{text.credit}</h3>
          <p className="text-body-sm text-text-muted">{creditOn ? text.creditOnNote : text.creditOffNote}</p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={creditOn}
          aria-labelledby={`${id}-credit`}
          disabled={!canCredit}
          onClick={() => {
            setProblem(null);
            setCreditOn((on) => !on);
          }}
          className={`relative h-6.5 w-11.5 shrink-0 rounded-full transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-50 ${creditOn ? "bg-green" : "bg-input-border"}`}
        >
          <span
            aria-hidden="true"
            className={`absolute top-0.75 left-0.75 size-5 rounded-full bg-white shadow-card transition-transform duration-150 motion-reduce:transition-none ${creditOn ? "translate-x-5" : ""}`}
          />
        </button>
      </div>
      {creditOn && (
        <div className="flex gap-3">
          {[
            { key: "limit", label: text.limit, value: limit, set: setLimit },
            { key: "days", label: text.days, value: days, set: setDays },
          ].map((f) => (
            <div key={f.key} className="min-w-0 flex-1">
              <label htmlFor={`${id}-${f.key}`} className="text-label">{f.label}</label>
              <div className={`mt-1.5 ${box}`}>
                <input
                  id={`${id}-${f.key}`}
                  inputMode={f.key === "days" ? "numeric" : "decimal"}
                  autoComplete="off"
                  value={f.value}
                  disabled={!canCredit}
                  aria-invalid={problem === "badCredit" || undefined}
                  onChange={(e) => {
                    setProblem(null);
                    f.set(e.target.value);
                  }}
                  className={boxInput}
                />
              </div>
            </div>
          ))}
        </div>
      )}
      {!canCredit && <Locked text={text.creditLocked} />}

      <div aria-live="polite">{problem && <Note note={{ good: false, text: text.moneyFails[problem as keyof Text["moneyFails"]] ?? text.moneyFails.failed }} />}</div>
      <button type="submit" disabled={pending} className={`${primaryButton} h-12 md:h-12`}>
        <Check size={20} strokeWidth={1.9} aria-hidden="true" />
        {pending ? text.saving : text.save}
      </button>
    </form>
  );
}

function Locked({ text }: { text: string }) {
  return (
    <p className="flex items-center gap-2 text-caption text-text-muted">
      <Lock size={14} strokeWidth={1.9} aria-hidden="true" />
      {text}
    </p>
  );
}
