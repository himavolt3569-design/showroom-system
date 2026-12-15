"use client";

import { Check, ChevronDown, CircleAlert, CircleCheck, ListChecks, Lock, Plus, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition, type ReactNode } from "react";
import { More } from "@/components/more";
import { Select } from "@/components/select";
import { TypeOrPick } from "@/components/type-or-pick";
import { nameKey, type NamedOption } from "@/lib/catalog-rules";
import type { Dates } from "@/lib/dates";
import { formatExpiry, parseDay } from "@/lib/expiry";
import { formatRs } from "@/lib/format";
import type { PhotoCredit } from "@/lib/photo-search";
import { fill, type Messages } from "@/lib/i18n";
import { profitOnCost } from "@/lib/profit";
import { shopPrice } from "@/lib/shop-bill-rules";
import { bestPrice, compareSizes, discountText, PACK_UNITS, paisaToRs, paisaToText, priceAfterDiscount, rsToPaisa, UNITS, unitFromSize, type Unit } from "@/lib/product-rules";
import { emptySize, type ProductForm as Form, type ProductProblem, type SizeForm, type SizeProblem } from "@/lib/validation/product";
import { pickOrAddBrand, pickOrAddCategory, pickOrAddSubCategory, type PickResult } from "../categories/actions";
import { primaryButton, secondaryButton } from "../../settings/staff/staff-ui";
import { removePhoto, uploadPhoto, type PhotoResult } from "../photo-actions";
import { saveProduct, type SaveProblem } from "./actions";
import { ProductPhoto } from "./product-photo";

// The add and edit product form (T9). Laid out like the Add Staff form: white
// cards, labels above fields, one green Save. Sizes are cards inside the
// second card; each has its own prices and, optionally, quantity prices.
// Prem Sir's form also has a cost per size and the profit on cost (T11); the
// server decides that (showCost), and nobody else's form gets the field.

type Text = Messages["products"];
type CatalogText = Messages["catalog"];
type SubOption = NamedOption & { categoryId: string };

export type ProductFormStart = {
  form: Form;
  category: NamedOption | null;
  subCategory: NamedOption | null;
  brand: NamedOption | null;
  /** Our code per size id, shown on saved sizes. */
  sizeCodes: Record<string, string>;
  code: string | null;
  photoUrl: string | null;
  photoCredit: PhotoCredit | null;
};

/** A photo chosen on the Add form, saved right after the product. */
type PendingPhoto = { file: File; url: string };

type Props = {
  start: ProductFormStart;
  categories: NamedOption[];
  subCategories: SubOption[];
  brands: NamedOption[];
  canPrice: boolean;
  /** The normal % off MRP for shops (T34), for the "Price for shops" hint. */
  shopPct: number;
  /** Super Admin only (T11): the cost field and profit on cost. */
  showCost?: boolean;
  /** "Move stock": a new size can get its first stock here. */
  canStock: boolean;
  dates: Dates;
  text: Text;
  catalogText: CatalogText;
};

const input =
  "h-12 w-full rounded-control border border-input-border bg-surface px-4 text-body text-charcoal aria-invalid:border-danger disabled:bg-surface-muted disabled:text-text-muted md:h-11";

let nextKey = 0;
const key = () => `new-${++nextKey}`;


export function ProductForm({ start, categories, subCategories, brands, canPrice, shopPct, showCost = false, canStock, dates, text, catalogText }: Props) {
  const router = useRouter();
  const id = useId();
  const [form, setForm] = useState<Form>(start.form);
  // A stable React key per size card, so typing never jumps between cards.
  const [keys, setKeys] = useState<string[]>(() => start.form.sizes.map((s) => s.id ?? key()));
  const [category, setCategory] = useState(start.category);
  const [subCategory, setSubCategory] = useState(start.subCategory);
  const [brand, setBrand] = useState(start.brand);
  const [subs, setSubs] = useState(subCategories);
  const [cats, setCats] = useState(categories);
  const [brandList, setBrandList] = useState(brands);
  const [problems, setProblems] = useState<ProductProblem[]>([]);
  const [sizeProblems, setSizeProblems] = useState<SizeProblem[][]>([]);
  const [reason, setReason] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [sizeCodes, setSizeCodes] = useState(start.sizeCodes);
  const [pending, startSaving] = useTransition();
  const isNew = !start.form.id;
  const [newPhoto, setNewPhoto] = useState<PendingPhoto | null>(null);

  const set = (patch: Partial<Form>) => {
    setSaved(false);
    setForm((f) => ({ ...f, ...patch }));
  };
  const setSize = (index: number, patch: Partial<SizeForm>) =>
    set({ sizes: form.sizes.map((s, i) => (i === index ? { ...s, ...patch } : s)) });

  const has = (p: ProductProblem) => problems.includes(p);
  const field = (name: string) => `${id}-${name}`;

  async function addCatalog(add: () => Promise<PickResult>) {
    const result = await add();
    if (!result.ok) {
      setReason(catalogText[result.reason]);
      return null;
    }
    setReason(null);
    return result.option;
  }

  function submit() {
    setReason(null);
    startSaving(async () => {
      const result = await saveProduct({
        ...form,
        categoryId: category?.id ?? "",
        subCategoryId: subCategory?.id ?? "",
        brandId: brand?.id ?? "",
      });
      if (result.ok) {
        setProblems([]);
        setSizeProblems([]);
        if (isNew) {
          const photoSaved = newPhoto ? (await savePendingPhoto(result.id, newPhoto)).ok : true;
          router.push(`/inventory/products/${result.id}?added=${encodeURIComponent(result.code)}${photoSaved ? "" : "&photo=failed"}${result.stockFailed ? "&stock=failed" : ""}`);
        } else {
          // Sizes added just now get their ids, so the next save changes them instead of adding them again.
          if (result.sizes.length === form.sizes.length) {
            setForm((f) => ({ ...f, sizes: f.sizes.map((s, i) => ({ ...s, id: result.sizes[i].id })) }));
            setSizeCodes(Object.fromEntries(result.sizes.map((s) => [s.id, s.code])));
          }
          setSaved(true);
          if (result.stockFailed) setReason(text.stockFailed);
          router.refresh();
        }
        return;
      }
      setProblems(result.problems);
      setSizeProblems(result.sizeProblems);
      setReason(result.reason ? text.reasons[result.reason as SaveProblem] : text.checkBelow);
    });
  }

  const productId = start.form.id;
  const refresh = () => router.refresh();
  // A saved product's photo is saved at once; a new one's is kept here and saved with it.
  const onUpload = async (file: File) => {
    if (productId) return problemOf(await uploadPhoto("products", productId, photoForm(file)), refresh);
    setNewPhoto({ file, url: URL.createObjectURL(file) });
    return null;
  };
  const onRemove = async () => {
    if (productId) return problemOf(await removePhoto("products", productId), refresh);
    setNewPhoto(null);
    return null;
  };
  const credit = start.photoCredit;

  const subOptions = subs.filter((s) => s.categoryId === category?.id);
  // The chosen category's sub-categories, smallest first, to pick as sizes
  // (he may keep sizes such as 500 ml, 1 liter as sub-categories).
  const subSizes = subOptions.map((s) => s.name).sort(compareSizes);
  const allProblems = [...problems.map((p) => text.problems[p])];

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
      className="flex flex-col gap-4"
    >
      <div className="rounded-card bg-surface p-5 shadow-card md:p-6">
        <ProductPhoto
          name={form.name || text.title}
          photoUrl={newPhoto?.url ?? start.photoUrl}
          credit={credit && start.photoUrl ? fill(catalogText.credit, { title: credit.title || form.name, creator: credit.creator || "—", license: credit.license.toUpperCase(), source: credit.source }) : null}
          hint={newPhoto ? text.photoLater : text.photoHint}
          onUpload={onUpload}
          onRemove={onRemove}
          text={text}
          catalogText={catalogText}
        />
      </div>

      <section className="rounded-card bg-surface p-5 shadow-card md:p-6">
        <h2 className="text-heading">{text.detailsTitle}</h2>
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <Field id={field("name")} label={text.name}>
            <input
              id={field("name")}
              autoComplete="off"
              maxLength={100}
              value={form.name}
              placeholder={text.namePlaceholder}
              onChange={(e) => set({ name: e.target.value })}
              aria-invalid={has("badName") || undefined}
              className={input}
            />
          </Field>

          <div className={has("noCategory") ? "[&_input]:border-danger" : ""}>
            <TypeOrPick
              label={text.category}
              options={cats}
              text={catalogText.pick}
              value={category}
              onPick={(option) => {
                if (option.id !== category?.id) setSubCategory(null);
                setCategory(option);
                setSaved(false);
              }}
              onAdd={async (name) => {
                const option = await addCatalog(() => pickOrAddCategory(name));
                if (option) {
                  setCats((list) => (list.some((c) => c.id === option.id) ? list : [...list, option]));
                  if (option.id !== category?.id) setSubCategory(null);
                  setCategory(option);
                }
                return option;
              }}
            />
          </div>
        </div>

        <More label={text.moreProduct} open={problems.some((p) => p === "badDescription" || p === "badCommission" || p === "badWarnDays")}>
          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <TypeOrPick
                key={category?.id ?? "none"}
                label={`${text.subCategory} (${text.optional})`}
                options={subOptions}
                text={catalogText.pick}
                value={subCategory}
                disabled={!category}
                placeholder={category ? undefined : text.pickCategoryFirst}
                onPick={(option) => {
                  setSubCategory(option);
                  setSaved(false);
                }}
                onClear={() => setSubCategory(null)}
                onAdd={async (name) => {
                  if (!category) return null;
                  const option = await addCatalog(() => pickOrAddSubCategory(category.id, name));
                  if (option) {
                    setSubs((list) => (list.some((s) => s.id === option.id) ? list : [...list, { ...option, categoryId: category.id }]));
                    setSubCategory(option);
                  }
                  return option;
                }}
              />
            </div>

            <div>
              <TypeOrPick
                label={`${text.brand} (${text.optional})`}
                options={brandList}
                text={catalogText.pick}
                value={brand}
                onPick={(option) => {
                  setBrand(option);
                  setSaved(false);
                }}
                onClear={() => setBrand(null)}
                onAdd={async (name) => {
                  const option = await addCatalog(() => pickOrAddBrand(name));
                  if (option) {
                    setBrandList((list) => (list.some((b) => b.id === option.id) ? list : [...list, option]));
                    setBrand(option);
                  }
                  return option;
                }}
              />
            </div>

            <Field id={field("description")} label={`${text.description} (${text.optional})`} className="md:col-span-2">
              <textarea
                id={field("description")}
                rows={2}
                maxLength={1000}
                value={form.description}
                onChange={(e) => set({ description: e.target.value })}
                aria-invalid={has("badDescription") || undefined}
                className={`${input} h-auto py-2.5 md:h-auto`}
              />
            </Field>

            <Field id={field("commission")} label={`${text.commission} (${text.optional})`} hint={text.commissionHint}>
              <input
                id={field("commission")}
                inputMode="decimal"
                autoComplete="off"
                value={form.commissionPct}
                disabled={!canPrice}
                onChange={(e) => set({ commissionPct: e.target.value })}
                aria-invalid={has("badCommission") || undefined}
                className={input}
              />
            </Field>

            <Field id={field("warnDays")} label={text.warnDays} hint={text.warnDaysHint}>
              <input
                id={field("warnDays")}
                inputMode="numeric"
                autoComplete="off"
                value={form.expiryWarnDays}
                onChange={(e) => set({ expiryWarnDays: e.target.value })}
                aria-invalid={has("badWarnDays") || undefined}
                className={input}
              />
            </Field>
          </div>
        </More>
      </section>

      <section className="rounded-card bg-surface p-5 shadow-card md:p-6">
        <h2 className="text-heading">{text.sizesTitle}</h2>
        {!canPrice && (
          <p className="mt-3 flex gap-2 rounded-control bg-info-bg px-4 py-3 text-body-sm text-info">
            <Lock size={18} strokeWidth={1.9} aria-hidden="true" className="mt-px shrink-0" />
            {text.pricesLocked}
          </p>
        )}

        <ol className="mt-4 flex flex-col gap-4">
          {form.sizes.map((size, index) => (
            <SizeCard
              key={keys[index]}
              index={index}
              size={size}
              code={size.id ? sizeCodes[size.id] : undefined}
              problems={sizeProblems[index] ?? []}
              canPrice={canPrice}
              shopPct={shopPct}
              showCost={showCost}
              canStock={canStock && !size.id}
              dates={dates}
              canRemove={form.sizes.length > 1}
              categoryName={category?.name ?? null}
              subSizes={subSizes}
              takenSizes={form.sizes.filter((_, i) => i !== index).map((s) => nameKey(s.size))}
              text={text}
              onChange={(patch) => setSize(index, patch)}
              onRemove={() => {
                set({ sizes: form.sizes.filter((_, i) => i !== index) });
                setKeys((k) => k.filter((_, i) => i !== index));
                setSizeProblems((p) => p.filter((_, i) => i !== index));
              }}
            />
          ))}
        </ol>

        <button
          type="button"
          onClick={() => {
            set({ sizes: [...form.sizes, showCost ? { ...emptySize(), cost: "" } : emptySize()] });
            setKeys((k) => [...k, key()]);
          }}
          className={`${secondaryButton} mt-4`}
        >
          <Plus size={19} strokeWidth={2} aria-hidden="true" />
          {text.addSize}
        </button>
      </section>

      {(reason || allProblems.length > 0) && (
        <div role="alert" className="flex gap-2.5 rounded-control bg-danger-bg px-4 py-3 text-body-sm text-danger">
          <CircleAlert size={20} strokeWidth={1.9} aria-hidden="true" className="mt-px shrink-0" />
          <ul>
            {reason && <li>{reason}</li>}
            {allProblems.map((p) => <li key={p}>{p}</li>)}
          </ul>
        </div>
      )}
      {saved && (
        <p role="status" className="flex items-center gap-2 text-body-sm text-good">
          <CircleCheck size={18} strokeWidth={2} aria-hidden="true" />
          {text.saved}
        </p>
      )}

      <div className="flex flex-wrap gap-3">
        <button type="submit" disabled={pending} className={primaryButton}>
          {pending ? text.saving : text.save}
        </button>
        <Link href="/inventory/products" className={secondaryButton}>{text.cancel}</Link>
      </div>
    </form>
  );
}

function photoForm(file: File): FormData {
  const form = new FormData();
  form.set("photo", file);
  return form;
}

function problemOf(result: PhotoResult, refresh: () => void) {
  if (result.ok) refresh();
  return result.ok ? null : result.reason;
}

/** Saves the photo chosen on the Add form, now that the product exists. */
function savePendingPhoto(id: string, photo: PendingPhoto): Promise<PhotoResult> {
  return uploadPhoto("products", id, photoForm(photo.file));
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

function SizeCard({ index, size, code, problems, canPrice, shopPct, showCost, canStock, dates, canRemove, categoryName, subSizes, takenSizes, text, onChange, onRemove }: {
  index: number; size: SizeForm; code?: string; problems: SizeProblem[]; canPrice: boolean; shopPct: number; showCost: boolean; canRemove: boolean;
  canStock: boolean; dates: Dates;
  /** The product's category, and its sub-categories to pick a size from. */
  categoryName: string | null; subSizes: string[]; takenSizes: string[];
  text: Text; onChange: (patch: Partial<SizeForm>) => void; onRemove: () => void;
}) {
  const id = useId();
  const [picking, setPicking] = useState(false);
  const field = (name: string) => `${id}-${name}`;
  const has = (...p: SizeProblem[]) => p.some((x) => problems.includes(x)) || undefined;
  const unit = size.unit as Unit;
  const mrp = rsToPaisa(size.mrp);
  const price = rsToPaisa(size.price);
  // The counter sells at MRP minus the discount (developer, 2026-12-15). The
  // price is worked out only when MRP or the discount is typed, so a saved one stays to the paisa.
  const discount = size.discount ?? discountText(mrp, price);
  const normalShop = shopPrice(mrp !== null && mrp > 0 ? mrp : null, null, null, shopPct);
  const shopHint = normalShop
    ? fill(text.shopPriceHint, { pct: shopPct, rs: formatRs(paisaToRs(normalShop.price)) })
    : text.shopPriceHintNoMrp;
  const priceFor = (mrpText: string, discountText: string) => {
    const paisa = rsToPaisa(mrpText);
    const p = priceAfterDiscount(paisa !== null && Number.isFinite(paisa) ? paisa : null, discountText);
    return p === null ? "" : Number.isNaN(p) ? "?" : paisaToText(p); // "?": the form then says the discount is wrong
  };
  const profit = showCost ? profitOnCost(rsToPaisa(size.cost ?? ""), price) : null;
  const sets = size.qtyPrices
    .map((q) => ({ qty: Number(q.qty), price: rsToPaisa(q.price) ?? NaN }))
    .filter((q) => Number.isInteger(q.qty) && q.qty > 1 && q.price > 0);
  const example = price && price > 0 && sets.length ? exampleLine(sets, price, text) : null;
  const title = size.size.trim() || fill(text.sizeN, { n: index + 1 });
  const expiry = parseDay(size.stockExpiry ?? "");

  return (
    <li className={canRemove ? "rounded-card border border-divider p-4 md:p-5" : ""}>
      {/* One size only: no box inside the box, and no "Size 1". */}
      <div className={`mb-3 flex items-center gap-3 ${canRemove || code ? "" : "hidden"}`}>
        <h3 className="min-w-0 flex-1 truncate text-body font-semibold">
          {title}
          {code && <span className="ml-2 text-caption font-medium text-text-muted">{fill(text.ourCode, { code })}</span>}
        </h3>
        {canRemove && (
          <button
            type="button"
            onClick={onRemove}
            aria-label={`${text.removeSize}: ${title}`}
            title={text.removeSize}
            className="flex size-10 shrink-0 items-center justify-center rounded-control text-danger hover:bg-danger-bg"
          >
            <Trash2 size={18} strokeWidth={1.9} aria-hidden="true" />
          </button>
        )}
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Field id={field("size")} label={`${text.size} (${text.optional})`} className="lg:col-span-2">
          <input
            id={field("size")}
            autoComplete="off"
            maxLength={40}
            value={size.size}
            placeholder={text.sizePlaceholder}
            onChange={(e) => onChange({ size: e.target.value })}
            aria-invalid={has("badSize", "sameSize")}
            className={input}
          />
          <p className="text-caption text-text-muted">{text.sizeHint}</p>
          {/* Type the size, or pick one of the category's sub-categories (500 ml, 1 liter…). */}
          {categoryName && subSizes.length > 0 && (
              <div>
                <button
                  type="button"
                  onClick={() => setPicking((p) => !p)}
                  aria-expanded={picking}
                  aria-controls={field("subs")}
                  className="-ml-2 inline-flex min-h-9 items-center gap-1.5 rounded-control px-2 py-1 text-left text-body-sm font-semibold text-green hover:bg-green-tint"
                >
                  <ListChecks size={17} strokeWidth={1.9} aria-hidden="true" className="shrink-0" />
                  {fill(text.pickFromSubs, { category: categoryName, count: subSizes.length })}
                  <ChevronDown size={16} strokeWidth={1.9} aria-hidden="true" className={`shrink-0 transition-transform duration-150 ${picking ? "rotate-180" : ""}`} />
                </button>
                {picking && (
                  <ul id={field("subs")} aria-label={fill(text.subSizesOf, { category: categoryName })} className="mt-1 flex flex-wrap gap-2">
                    {subSizes.map((name) => {
                      const on = nameKey(name) === nameKey(size.size);
                      const taken = !on && takenSizes.includes(nameKey(name));
                      return (
                        <li key={name}>
                          <button
                            type="button"
                            aria-pressed={on}
                            disabled={taken}
                            title={taken ? text.sizeTaken : undefined}
                            onClick={() => {
                              // "500 ml" → Sold by ml, "1 liter" → Litre, "Carton of 24" → Carton, 24 inside.
                              const sold = unitFromSize(name);
                              onChange({
                                size: name,
                                ...(sold ? { unit: sold.unit, packSize: String(sold.packSize ?? (PACK_UNITS.includes(sold.unit) ? size.packSize : 1)) } : {}),
                              });
                              setPicking(false);
                            }}
                            className={`inline-flex min-h-9 items-center gap-1 rounded-full border px-3.5 text-body-sm font-medium transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-45 ${
                              on ? "border-green bg-green text-white" : "border-divider bg-surface text-charcoal hover:border-green hover:bg-green-tint"
                            }`}
                          >
                            {on && <Check size={15} strokeWidth={2.2} aria-hidden="true" />}
                            {name}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
          )}
        </Field>
        <Field id={field("unit")} label={text.unit} className={PACK_UNITS.includes(unit) ? "" : "lg:col-span-2"}>
          <Select
            id={field("unit")}
            value={size.unit}
            options={UNITS.map((u) => ({ value: u, label: text.units[u] }))}
            onChange={(unit) => onChange({ unit, packSize: unit === "dozen" ? "12" : size.packSize })}
            invalid={has("badUnit")}
          />
        </Field>
        {PACK_UNITS.includes(unit) && (
          <Field id={field("pack")} label={text.packSize} hint={unit === "dozen" ? text.dozenIs12 : undefined}>
            <input
              id={field("pack")}
              inputMode="numeric"
              autoComplete="off"
              value={unit === "dozen" ? "12" : size.packSize}
              disabled={unit === "dozen"}
              onChange={(e) => onChange({ packSize: e.target.value })}
              aria-invalid={has("badPackSize")}
              className={input}
            />
          </Field>
        )}
      </div>

      <div className="mt-4 grid grid-cols-2 gap-4 lg:grid-cols-4">
        {showCost && (
          <Field id={field("cost")} label={text.cost}>
            <input
              id={field("cost")}
              inputMode="decimal"
              autoComplete="off"
              value={size.cost ?? ""}
              onChange={(e) => onChange({ cost: e.target.value })}
              aria-invalid={has("badCost")}
              aria-describedby={field("cost-hint")}
              className={input}
            />
            <p id={field("cost-hint")} className="flex items-center gap-1 text-caption text-text-muted">
              <Lock size={13} strokeWidth={2} aria-hidden="true" className="shrink-0" />
              {text.costHint}
            </p>
          </Field>
        )}
        <Field id={field("mrp")} label={text.mrp}>
          <input
            id={field("mrp")}
            inputMode="decimal"
            autoComplete="off"
            value={size.mrp}
            disabled={!canPrice}
            onChange={(e) => onChange({ mrp: e.target.value, price: priceFor(e.target.value, discount) })}
            aria-invalid={has("badMrp", "priceNeedsMrp")}
            className={input}
          />
        </Field>
        <Field id={field("discount")} label={text.discount}>
          <input
            id={field("discount")}
            inputMode="decimal"
            autoComplete="off"
            placeholder="0"
            value={discount}
            disabled={!canPrice}
            onChange={(e) => onChange({ discount: e.target.value, price: priceFor(size.mrp, e.target.value) })}
            aria-invalid={has("badPrice", "priceAboveMrp")}
            className={input}
          />
          {price !== null && price > 0 && (
            <p className="text-caption font-semibold text-charcoal">{fill(text.customerPays, { rs: formatRs(paisaToRs(price)) })}</p>
          )}
          {/* Saved before discounts: an MRP but no price. Typing a discount (0 too) gives it one. */}
          {price === null && mrp !== null && mrp > 0 && <p className="text-caption text-text-muted">{text.noPrice}</p>}
          {/* Profit on cost (spec: "Profit"), never "% of MRP". Only on Prem Sir's form. */}
          {profit && (
            <p className={`text-caption font-semibold ${profit.profit < 0 ? "text-danger" : "text-good"}`}>
              {fill(profit.profit < 0 ? text.loss : text.profit, {
                rs: formatRs(paisaToRs(Math.abs(profit.profit))),
                pct: profit.pct,
              })}
            </p>
          )}
        </Field>
        {/* First stock (developer, 2026-12-12): no trip to the Stock page for a new product. */}
        {canStock && (
          <Field id={field("stock")} label={fill(text.stockQty, { unit: text.units[unit] })}>
            <input id={field("stock")} inputMode="numeric" autoComplete="off" value={size.stockQty ?? ""}
              onChange={(e) => onChange({ stockQty: e.target.value })} aria-invalid={has("badStockQty")} className={input} />
          </Field>
        )}
      </div>

      <More
        label={canStock ? text.moreNewSize : text.moreSize}
        open={Boolean(has("badLowStock", "badBarcode", "sameBarcode", "badBatchNo", "badExpiry", "badQtyPrice", "sameSetQty", "setDearer", "setAboveMrp", "setNeedsPrice", "badShopPrice", "shopPriceAboveMrp"))}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          {canStock && (
            <>
              <Field id={field("stock-batch")} label={text.stockBatch} hint={text.stockBatchHint}>
                <input id={field("stock-batch")} autoComplete="off" maxLength={40} value={size.stockBatch ?? ""}
                  onChange={(e) => onChange({ stockBatch: e.target.value })} aria-invalid={has("badBatchNo")} className={input} />
              </Field>
              <Field id={field("stock-expiry")} label={text.stockExpiry}
                hint={expiry && dates.cal === "bs" ? fill(text.stockInBs, { date: formatExpiry(expiry, dates) }) : undefined}>
                <input id={field("stock-expiry")} type="date" value={size.stockExpiry ?? ""}
                  onChange={(e) => onChange({ stockExpiry: e.target.value })} aria-invalid={has("badExpiry")} className={input} />
              </Field>
            </>
          )}
          {/* T34: what every external shop pays; empty = MRP minus the normal % (or the shop's own). */}
          <Field id={field("shop-price")} label={`${text.shopPrice} (${text.optional})`} hint={shopHint}>
            <input
              id={field("shop-price")}
              inputMode="decimal"
              autoComplete="off"
              value={size.shopPrice ?? ""}
              disabled={!canPrice}
              onChange={(e) => onChange({ shopPrice: e.target.value })}
              aria-invalid={has("badShopPrice", "shopPriceAboveMrp")}
              className={input}
            />
          </Field>
          <Field id={field("barcode")} label={`${text.barcode} (${text.optional})`} hint={text.barcodeHint}>
            <input
              id={field("barcode")}
              inputMode="numeric"
              autoComplete="off"
              maxLength={40}
              value={size.barcode}
              onChange={(e) => onChange({ barcode: e.target.value })}
              aria-invalid={has("badBarcode", "sameBarcode")}
              className={input}
            />
          </Field>
          <Field id={field("low")} label={text.lowStockAt} hint={text.lowStockHint}>
            <input
              id={field("low")}
              inputMode="numeric"
              autoComplete="off"
              value={size.lowStock ?? ""}
              placeholder="10"
              onChange={(e) => onChange({ lowStock: e.target.value })}
              aria-invalid={has("badLowStock")}
              className={input}
            />
          </Field>
        </div>

        {/* Price by quantity (client, 2026-12-08): "2 for Rs 280, 3 for Rs 400". */}
        <fieldset className="mt-4 rounded-control bg-surface-muted p-3 md:p-4" disabled={!canPrice}>
          <legend className="sr-only">{text.qtyTitle}</legend>
          <p aria-hidden="true" className="text-label">{text.qtyTitle}</p>
          <p className="text-caption text-text-muted">{text.qtyText}</p>
          {size.qtyPrices.length > 0 && (
            <ul className="mt-3 flex flex-col gap-2">
              {size.qtyPrices.map((row, i) => {
                const qty = Number(row.qty);
                const total = rsToPaisa(row.price);
                const each = Number.isInteger(qty) && qty > 1 && total && total > 0 ? Math.round(total / qty) : null;
                const update = (patch: Partial<typeof row>) =>
                  onChange({ qtyPrices: size.qtyPrices.map((r, j) => (j === i ? { ...r, ...patch } : r)) });
                return (
                  <li key={i}>
                    <div className="flex items-end gap-2">
                      <label className="flex w-20 shrink-0 flex-col gap-1 text-caption text-text-muted sm:w-24">
                        {text.qtyPieces}
                        <input inputMode="numeric" autoComplete="off" value={row.qty} onChange={(e) => update({ qty: e.target.value })}
                          aria-invalid={has("badQtyPrice", "sameSetQty")} className={input} />
                      </label>
                      <label className="flex min-w-0 flex-1 flex-col gap-1 text-caption text-text-muted sm:max-w-40">
                        {text.qtyPrice}
                        <input inputMode="decimal" autoComplete="off" value={row.price} onChange={(e) => update({ price: e.target.value })}
                          aria-invalid={has("badQtyPrice", "setDearer", "setAboveMrp", "setNeedsPrice")} className={input} />
                      </label>
                      <button
                        type="button"
                        onClick={() => onChange({ qtyPrices: size.qtyPrices.filter((_, j) => j !== i) })}
                        aria-label={text.removeQty}
                        title={text.removeQty}
                        className="mb-0.5 flex size-11 shrink-0 items-center justify-center rounded-control text-text-muted hover:bg-surface"
                      >
                        <X size={18} strokeWidth={1.9} aria-hidden="true" />
                      </button>
                    </div>
                    {each && <p className="mt-1 text-caption text-text-muted">{fill(text.each, { price: formatRs(paisaToRs(each)).replace(/^Rs /, "") })}</p>}
                  </li>
                );
              })}
            </ul>
          )}
          {example && <p className="mt-2 text-caption text-good">{example}</p>}
          {canPrice && size.qtyPrices.length < 10 && (
            <button
              type="button"
              onClick={() => onChange({ qtyPrices: [...size.qtyPrices, { qty: String(nextQty(size.qtyPrices)), price: "" }] })}
              className="mt-2 inline-flex h-10 items-center gap-1.5 rounded-control px-2 text-body-sm font-semibold text-green hover:bg-green-tint"
            >
              <Plus size={17} strokeWidth={2} aria-hidden="true" />
              {text.addQty}
            </button>
          )}
        </fieldset>
      </More>


      {problems.length > 0 && (
        <ul role="alert" className="mt-3 flex flex-col gap-1 text-body-sm text-danger">
          {problems.map((p) => (
            <li key={p} className="flex gap-1.5">
              <CircleAlert size={17} strokeWidth={2} aria-hidden="true" className="mt-0.5 shrink-0" />
              {text.problems[p]}
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

/** The next quantity to offer: one more than the biggest so far, starting at 2. */
function nextQty(rows: { qty: string }[]): number {
  const qtys = rows.map((r) => Number(r.qty)).filter((n) => Number.isInteger(n));
  return Math.max(1, ...qtys) + 1;
}

/** "Example: 5 pieces cost Rs 680 (3 + 2)." for one more than the biggest set. */
function exampleLine(sets: { qty: number; price: number }[], unitPrice: number, text: Text): string {
  const qty = Math.max(...sets.map((s) => s.qty)) + 2;
  const best = bestPrice(qty, unitPrice, sets);
  const mix = best.parts.flatMap((p) => Array.from({ length: p.count }, () => String(p.qty))).join(" + ");
  return fill(text.example, { qty, total: formatRs(paisaToRs(best.total)), mix });
}
