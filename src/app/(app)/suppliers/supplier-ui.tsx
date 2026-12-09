import { ArrowLeft, CircleCheck, CircleOff, HandCoins, ShoppingBag, Truck, Wallet } from "lucide-react";
import Link from "next/link";
import { NumberCard } from "@/components/number-card";
import { formatExpiry, parseDay } from "@/lib/expiry";
import { formatRs, moneyCard } from "@/lib/format";
import { fill, type Lang, type Messages } from "@/lib/i18n";
import { adToBs, formatBs } from "@/lib/nepali-date";
import type { PurchaseSummary } from "@/lib/purchases";
import { secondaryButton } from "../settings/staff/staff-ui";

// Bits shared by the Suppliers and Purchase pages (T15). No hooks, so server
// and browser components can both use them.

type Text = Messages["suppliers"];

export const rs = (paisa: number) => formatRs(paisa / 100);

/** "23 Mangsir 2083 (9 Dec 2026)" from an AD "YYYY-MM-DD". */
export function dayLabel(ad: string, lang: Lang): string {
  const day = parseDay(ad);
  return day ? formatExpiry(day, lang) : ad;
}

/** "Mangsir 2083": this Nepali month, for the number cards. */
export function bsMonthLabel(todayAd: string, lang: Lang): string {
  const day = parseDay(todayAd);
  return day ? formatBs(adToBs(day), lang).replace(/^\S+\s/, "") : "";
}

/** What is owed to a supplier: "Rs 2,712", "Paid ahead Rs 5" or "Settled". */
export function BalanceText({ paisa, text }: { paisa: number; text: Text }) {
  if (paisa > 0) return <span className="font-semibold whitespace-nowrap text-burnt-orange">{rs(paisa)}</span>;
  if (paisa < 0) return <span className="whitespace-nowrap text-good">{fill(text.advance, { amount: rs(-paisa) })}</span>;
  return <span className="text-text-muted">{text.settled}</span>;
}

/** Round photo, or the first letter when there is none. */
export function SupplierPhoto({ name, url, size = "sm" }: { name: string; url: string | null; size?: "sm" | "lg" }) {
  const box = size === "sm" ? "size-10 text-body-sm" : "size-20 text-title";
  if (url) {
    // A signed link that expires (private bucket), so next/image can't cache it.
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={url} alt="" className={`${box} shrink-0 rounded-full bg-surface-muted object-cover`} />;
  }
  return (
    <span aria-hidden="true" className={`${box} flex shrink-0 items-center justify-center rounded-full bg-green-tint font-semibold text-green`}>
      {name.trim().charAt(0).toUpperCase()}
    </span>
  );
}

/** "In stock" or "Cancelled", with an icon (never colour alone). */
export function BillStatus({ cancelled, text }: { cancelled: boolean; text: Messages["purchase"] }) {
  const [Icon, label, tone] = cancelled
    ? [CircleOff, text.statusCancelled, "bg-surface-muted text-text-muted"]
    : [CircleCheck, text.statusSaved, "bg-good-bg text-good"];
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-3 py-0.5 text-caption whitespace-nowrap ${tone}`}>
      <Icon size={14} strokeWidth={2} aria-hidden="true" />
      {label}
    </span>
  );
}

/** Shown instead of the page while suppliers are switched off, or to someone without "Manage purchases". */
export function PurchaseClosed({ why, isAdmin, text }: { why: "off" | "noAccess"; isAdmin: boolean; text: Text }) {
  return (
    <section className="rounded-card bg-surface p-6 shadow-card">
      <p className="text-body text-text-muted">{why === "off" ? text.off : text.noAccess}</p>
      {why === "off" && isAdmin && (
        <>
          <p className="mt-1 text-body-sm text-text-muted">{text.offAdmin}</p>
          <Link href="/settings" className={`${secondaryButton} mt-4`}>{text.openSettings}</Link>
        </>
      )}
    </section>
  );
}

/**
 * The four number cards on both pages: suppliers, what is owed (a filter on
 * the Suppliers page), bought and paid this Nepali month.
 */
export function PurchaseCards({ summary, owedHref, owedActive = false, lang, text }: {
  summary: PurchaseSummary; owedHref?: string; owedActive?: boolean; lang: Lang; text: Text;
}) {
  const month = bsMonthLabel(summary.today, lang);
  return (
    <div className="grid grid-cols-2 gap-3 md:gap-3.5 xl:grid-cols-4">
      <NumberCard icon={Truck} label={text.suppliersCard} value={String(summary.suppliers.length)} tone="bg-charcoal text-white" />
      <NumberCard
        icon={HandCoins} label={text.toPayCard} value={moneyCard(summary.toPay)} tone="bg-tangerine text-charcoal" dark
        note={fill(text.toPayNote, { count: summary.toPayCount })}
        href={owedHref} active={owedActive} hint={owedHref ? (owedActive ? text.showAllAgain : text.showOnly) : undefined}
      />
      <NumberCard
        icon={ShoppingBag} label={text.boughtCard} value={moneyCard(summary.boughtThisMonth)} tone="bg-green text-white"
        note={`${month} · ${fill(text.billsNote, { count: summary.billsThisMonth })}`}
      />
      <NumberCard
        icon={Wallet} label={text.paidCard} value={moneyCard(summary.paidThisMonth)}
        tone="bg-burnt-orange text-white" note={month}
      />
    </div>
  );
}

export function BackLink({ href, text }: { href: string; text: string }) {
  return (
    <Link href={href} className="mt-1 inline-flex h-9 items-center gap-1.5 rounded-control pr-2 text-body-sm font-medium text-green hover:underline">
      <ArrowLeft size={18} strokeWidth={1.9} aria-hidden="true" />
      {text}
    </Link>
  );
}
