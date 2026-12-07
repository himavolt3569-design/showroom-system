import type { Metadata } from "next";
import type { ReactNode } from "react";
import { formatRs, formatRsShort } from "@/lib/format";
import { adToBs, fiscalYearOf, formatBs } from "@/lib/nepali-date";

export const metadata: Metadata = { title: "Design tokens · PasalPal" };

// The design tokens from docs/DESIGN-SYSTEM.md, shown on one page to check by eye.

type Swatch = { name: string; hex: string; use: string; className: string; dark?: boolean };

const BRAND: Swatch[] = [
  { name: "green", hex: "#0F6B4F", use: "Main buttons, active menu, links", className: "bg-green", dark: true },
  { name: "tangerine", hex: "#FF7A00", use: "One highlight per screen. Charcoal text only", className: "bg-tangerine" },
  { name: "burnt-orange", hex: "#B84B00", use: "Orange text and icons", className: "bg-burnt-orange", dark: true },
  { name: "ivory", hex: "#FFF9ED", use: "Page background", className: "bg-ivory" },
  { name: "charcoal", hex: "#1F2937", use: "Text, headings, tables", className: "bg-charcoal", dark: true },
];

const SUPPORTING: Swatch[] = [
  { name: "surface", hex: "#FFFFFF", use: "Cards, inputs, tab bar", className: "bg-surface" },
  { name: "surface-muted", hex: "#FBF4E6", use: "Table headers, pressed", className: "bg-surface-muted" },
  { name: "divider", hex: "#EFE6D6", use: "Lines between rows", className: "bg-divider" },
  { name: "input-border", hex: "#8B8173", use: "Input outlines, chart grey", className: "bg-input-border", dark: true },
  { name: "text-muted", hex: "#6B7280", use: "Labels, helper text", className: "bg-text-muted", dark: true },
  { name: "green-hover", hex: "#0B5A42", use: "Pressed green button", className: "bg-green-hover", dark: true },
  { name: "green-tint", hex: "#E8F3EE", use: "Selected rows, icon circles", className: "bg-green-tint" },
  { name: "tangerine-tint", hex: "#FFF1E0", use: "The one highlighted item", className: "bg-tangerine-tint" },
];

const STATUS = [
  { word: "In stock", icon: "✓", className: "bg-good-bg text-good" },
  { word: "Low stock", icon: "!", className: "bg-warning-bg text-warning" },
  { word: "Expired", icon: "✕", className: "bg-danger-bg text-danger" },
  { word: "Pending approval", icon: "i", className: "bg-info-bg text-info" },
];

const TYPE_SCALE = [
  { name: "number-xl", spec: "28 / 36 · 700", className: "text-number-xl", en: formatRs(2850420), ne: formatRs(2850420) },
  { name: "title", spec: "22 / 30 · 600", className: "text-title", en: "Inventory", ne: "सामान" },
  { name: "heading", spec: "18 / 26 · 600", className: "text-heading", en: "Low stock alerts", ne: "कम स्टकको सूचना" },
  { name: "body", spec: "16 / 24 · 400", className: "text-body", en: "Harpic 500ml, 24 pieces left", ne: "हार्पिक 500 मिलि, 24 वटा बाँकी" },
  { name: "body-sm", spec: "14 / 20 · 400", className: "text-body-sm", en: "Updated 5 minutes ago", ne: "5 मिनेट अघि अपडेट गरिएको" },
  { name: "label", spec: "13 / 18 · 500", className: "text-label", en: "Selling price", ne: "बिक्री मूल्य" },
  { name: "caption", spec: "12 / 16 · 500", className: "text-caption", en: "Paid · 2 hours ago", ne: "भुक्तानी भयो · 2 घण्टा अघि" },
];

const WEIGHTS = [
  { weight: "400", className: "font-normal" },
  { weight: "500", className: "font-medium" },
  { weight: "600", className: "font-semibold" },
  { weight: "700", className: "font-bold" },
];

const SAMPLE_AD = { year: 2026, month: 12, day: 7 };
const SAMPLE_BS = adToBs(SAMPLE_AD);

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <h2 className="text-heading">{title}</h2>
      {children}
    </section>
  );
}

function SwatchGrid({ swatches }: { swatches: Swatch[] }) {
  return (
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
      {swatches.map((s) => (
        <li key={s.name} className="overflow-hidden rounded-card bg-surface shadow-card">
          <div className={`flex h-20 items-end p-3 ${s.className} ${s.dark ? "text-white" : "text-charcoal"} border-b border-divider`}>
            <span className="text-label">{s.hex}</span>
          </div>
          <div className="p-3">
            <p className="text-label">{s.name}</p>
            <p className="text-caption text-text-muted">{s.use}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}

export default function DesignTokensPage() {
  return (
    <main className="mx-auto max-w-5xl space-y-8 px-4 py-6 sm:px-6 sm:py-10">
      <header className="space-y-1">
        <p className="text-number-xl" aria-label="PasalPal">
          <span className="text-green">pasal</span>
          <span className="text-tangerine">pal</span>
        </p>
        <h1 className="text-title">Design tokens</h1>
        <p className="text-body-sm text-text-muted">
          Colours, type and helpers from docs/DESIGN-SYSTEM.md. Font: Poppins.
        </p>
      </header>

      <Section title="Brand colours">
        <SwatchGrid swatches={BRAND} />
      </Section>

      <Section title="Supporting colours">
        <SwatchGrid swatches={SUPPORTING} />
      </Section>

      <Section title="Status colours">
        <ul className="flex flex-wrap gap-2">
          {STATUS.map((s) => (
            <li key={s.word} className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-caption ${s.className}`}>
              <span aria-hidden="true">{s.icon}</span>
              {s.word}
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Type scale">
        <ul className="divide-y divide-divider rounded-card bg-surface shadow-card">
          {TYPE_SCALE.map((t) => (
            <li key={t.name} className="grid gap-1 p-4 md:grid-cols-[10rem_1fr_1fr] md:items-baseline md:gap-4">
              <div>
                <p className="text-label">{t.name}</p>
                <p className="text-caption text-text-muted">{t.spec}</p>
              </div>
              <p className={t.className}>{t.en}</p>
              <p className={t.className} lang="ne">
                {t.ne}
              </p>
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Poppins weights">
        <ul className="grid gap-3 rounded-card bg-surface p-4 shadow-card sm:grid-cols-2">
          {WEIGHTS.map((w) => (
            <li key={w.weight} className={w.className}>
              <span className="text-caption text-text-muted">{w.weight}</span>
              <p>Stock, sales and money</p>
              <p lang="ne">स्टक, बिक्री र हिसाब</p>
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Sample text">
        <div className="grid gap-3 md:grid-cols-2">
          <p className="rounded-card bg-surface p-4 shadow-card">
            PasalPal keeps your shop&apos;s stock, sales and money in one place, from the
            factory to the customer.
          </p>
          <p className="rounded-card bg-surface p-4 shadow-card" lang="ne">
            पसलपालले तपाईंको पसलको स्टक, बिक्री र हिसाब एकै ठाउँमा राख्छ, कारखानादेखि ग्राहकसम्म।
          </p>
        </div>
      </Section>

      <Section title="Helpers">
        <dl className="divide-y divide-divider rounded-card bg-surface shadow-card">
          {[
            ["formatRs(2850420)", formatRs(2850420)],
            ["formatRsShort(2850420)", formatRsShort(2850420)],
            ["formatRsShort(12000000)", formatRsShort(12000000)],
            ["7 Dec 2026 in BS", formatBs(SAMPLE_BS, "en")],
            ["…in Nepali", formatBs(SAMPLE_BS, "ne")],
            ["Fiscal year", fiscalYearOf(SAMPLE_BS).label],
          ].map(([label, value]) => (
            <div key={label} className="flex items-baseline justify-between gap-4 p-4">
              <dt className="text-body-sm text-text-muted">{label}</dt>
              <dd className="text-right font-semibold">{value}</dd>
            </div>
          ))}
        </dl>
      </Section>
    </main>
  );
}
