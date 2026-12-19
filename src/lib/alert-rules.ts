/**
 * Alerts in the bell (T25). No server-only imports, so they can be tested.
 *
 * The database works out who sees which alert and when (my_alerts(), see
 * 20261210073123_alerts.sql). This file turns its rows into what the bell
 * shows: the number on the bell, where each alert leads, the sentence it
 * says, and Prem Sir's choice of when the daily sales summary appears.
 */
import type { Unit } from "./product-rules";

export const ALERT_KINDS = ["low", "out", "soon", "expired", "sales", "writeoff", "count", "handover", "holding", "shopnote"] as const;
export type AlertKind = (typeof ALERT_KINDS)[number];

export type Alert = {
  key: string;
  kind: AlertKind;
  /** When it started (ISO): went low, entered the warning days, expired, or the summary appeared. */
  since: string;
  read: boolean;
  placeId: string | null;
  placeName: string | null;
  productId: string | null;
  productName: string | null;
  size: string | null;
  unit: Unit | null;
  onHand: number | null;
  lowAt: number | null;
  batchNo: string | null;
  /** "2027-06-30" */
  expiresOn: string | null;
  /** The sales day, "2026-12-15" (Nepal). */
  day: string | null;
  bills: number | null;
  /** Paisa. */
  total: number | null;
  pieces: number | null;
  /** A sales summary's money received that day, paisa (T38); null on other alerts. */
  received: number | null;
  /** A seller's own day ("See own sales"), not the whole place's. */
  own: boolean;
  /** A picture beside stock, expiry and write-off alerts (pictures.ts). */
  photoUrl: string | null;
  /** A write-off or stock count to approve (T14, T18): its id and number. */
  refId: string | null;
  refCode: string | null;
  /** A write-off's reason ("damaged", …); a count's category (null = all items). */
  detail: string | null;
};

/** A row of my_alerts() as Supabase gives it (bigints may arrive as text). */
export type AlertRow = {
  key: string; kind: string; since: string; is_read: boolean;
  location_id: string | null; location_name: string | null;
  variant_id: string | null; product_id: string | null; product_name: string | null; size: string | null; unit: string | null;
  on_hand: number | string | null; low_stock_at: number | null;
  batch_id: string | null; batch_no: string | null; expires_on: string | null;
  day: string | null; bills: number | null; total_paisa: number | string | null; pieces: number | string | null;
  ref_id?: string | null; ref_code?: string | null; detail?: string | null;
  received_paisa?: number | string | null;
};

const num = (v: number | string | null): number | null => (v === null ? null : Number(v));

/** A database row → an alert. Rows of a kind this app doesn't know are dropped (null). */
export function toAlert(row: AlertRow, photoUrl: string | null): Alert | null {
  if (!(ALERT_KINDS as readonly string[]).includes(row.kind)) return null;
  return {
    key: row.key,
    kind: row.kind as AlertKind,
    since: row.since,
    read: row.is_read,
    placeId: row.location_id,
    placeName: row.location_name,
    productId: row.product_id,
    productName: row.product_name,
    size: row.size,
    unit: row.unit as Unit | null,
    onHand: num(row.on_hand),
    lowAt: row.low_stock_at,
    batchNo: row.batch_no,
    expiresOn: row.expires_on ? row.expires_on.slice(0, 10) : null,
    day: row.day ? row.day.slice(0, 10) : null,
    bills: row.bills,
    total: num(row.total_paisa),
    pieces: num(row.pieces),
    received: num(row.received_paisa ?? null),
    own: row.key.startsWith("mysales:"),
    photoUrl: row.kind === "sales" ? null : photoUrl,
    refId: row.ref_id ?? null,
    refCode: row.ref_code ?? null,
    detail: row.detail ?? null,
  };
}

/** The bell's number: nothing at 0, "9+" past 9. */
export function badgeText(unread: number): string | null {
  if (!Number.isFinite(unread) || unread <= 0) return null;
  return unread > 9 ? "9+" : String(Math.floor(unread));
}

export const unreadCount = (alerts: readonly Pick<Alert, "read">[]): number => alerts.filter((a) => !a.read).length;

/** The keys "Mark all read" sends: unread ones only. */
export const unreadKeys = (alerts: readonly Pick<Alert, "read" | "key">[]): string[] => alerts.filter((a) => !a.read).map((a) => a.key);

/** How many the bell lists; the rest are behind "View all" links on the pages. */
export const BELL_MAX = 30;

/**
 * Where a click leads: the place's Stock page filtered to low or out, the
 * Expiry page filtered to expired or expiring, that day's bills at that place,
 * or the write-off or stock count to approve.
 */
export function alertHref(alert: Pick<Alert, "kind" | "placeId" | "day"> & { refId?: string | null }): string {
  const q = new URLSearchParams();
  switch (alert.kind) {
    case "low":
    case "out":
      if (alert.placeId) q.set("place", alert.placeId);
      q.set("show", alert.kind);
      return `/inventory/stock?${q}`;
    case "soon":
    case "expired":
      return `/inventory/expiry?show=${alert.kind}`;
    case "sales":
      if (alert.day) q.set("day", alert.day);
      if (alert.placeId) q.set("place", alert.placeId);
      return q.size ? `/sales/bills?${q}` : "/sales/bills";
    case "writeoff":
      return alert.refId ? `/inventory/write-offs/${alert.refId}` : "/inventory/write-offs";
    case "count":
      return alert.refId ? `/inventory/counts/${alert.refId}` : "/inventory/counts";
    // Step C (T54): a hand-over that didn't match, and cash held too long (ref = the agent).
    case "handover":
      return "/agent-money";
    case "holding":
      return alert.refId ? `/agent-money/${alert.refId}` : "/agent-money";
    // Step D (T58): a shop says something is wrong with its bill (ref = the bill).
    case "shopnote":
      return alert.refId ? `/sales/${alert.refId}` : "/sales/bills";
  }
}

// ---------------------------------------------------------------- The summary time

/**
 * Prem Sir's choices for when a day's sales summary appears (Settings →
 * General): "" = the next morning, or every half hour from 12:00 to 23:30.
 */
export const SUMMARY_TIMES: readonly string[] = Array.from({ length: 24 }, (_, i) => {
  const minutes = 12 * 60 + i * 30;
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
});

/** "20:00:00" or "20:00" from the database → "20:00"; anything else (null too) → "" (next morning). */
export function summaryTime(value: string | null | undefined): string {
  const match = /^(\d{2}):(\d{2})(?::00)?$/.exec(value ?? "");
  return match && SUMMARY_TIMES.includes(`${match[1]}:${match[2]}`) ? `${match[1]}:${match[2]}` : "";
}

/** "20:00" → "8:00 pm"; "12:30" → "12:30 pm". */
export function clockText(time: string): string {
  const [h, m] = time.split(":").map(Number);
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${hour12}:${String(m).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
}
