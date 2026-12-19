"use client";

import { Bell, CircleAlert, ClipboardCheck, Clock, HandCoins, MessageSquareWarning, PackageMinus, PackageX, ReceiptText, TriangleAlert, Wallet, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { Suspense, use, useCallback, useEffect, useRef, useState } from "react";
import { markAlertsRead, refreshAlerts } from "@/lib/alert-actions";
import { BELL_MAX, alertHref, badgeText, unreadCount, unreadKeys, type Alert } from "@/lib/alert-rules";
import { parseDay } from "@/lib/expiry";
import { formatRs } from "@/lib/format";
import { formatDay, formatWhen, type Dates } from "@/lib/dates";
import { fill, type Messages } from "@/lib/i18n";
import { openUnderButton } from "./popover";

// The bell (T25). The mockups show it with a small tangerine number ("3"); no
// mockup shows it open, so the list copies the top bar's other menus: a white
// card under the button. Alerts come with the page, then again each time the
// bell opens, when the tab comes back into view, and every 5 minutes.

type Text = Messages["shell"];
type Props = { alerts: Promise<Alert[]>; text: Text; dates: Dates; id: string };

const REFRESH_MS = 5 * 60_000;

export function NotificationsBell(props: Props) {
  return (
    <Suspense fallback={<BellButton id={props.id} label={props.text.notifications} badge={null} />}>
      <LiveBell {...props} />
    </Suspense>
  );
}

function BellButton({ id, label, badge }: { id: string; label: string; badge: string | null }) {
  return (
    <button
      type="button"
      popoverTarget={id}
      aria-label={label}
      className="relative flex size-10 shrink-0 items-center justify-center rounded-control text-charcoal hover:bg-surface-muted"
    >
      <Bell size={26} strokeWidth={1.9} aria-hidden="true" />
      {badge && (
        <span aria-hidden="true" className="absolute top-0 right-0 flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-tangerine px-1 text-caption leading-none font-bold text-charcoal">
          {badge}
        </span>
      )}
    </button>
  );
}

function LiveBell({ alerts: fromPage, text, dates, id }: Props) {
  const first = use(fromPage);
  const [alerts, setAlerts] = useState(first);
  // A new page render (after a save elsewhere) brings fresh alerts.
  const [seen, setSeen] = useState(fromPage);
  if (seen !== fromPage) {
    setSeen(fromPage);
    setAlerts(first);
  }
  const panel = useRef<HTMLDivElement>(null);
  const busy = useRef(false);
  // Marked read here: a refresh that was already on its way mustn't show them unread again.
  const readHere = useRef(new Set<string>());

  const refresh = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      const fresh = await refreshAlerts();
      setAlerts(fresh.map((a) => (readHere.current.has(a.key) ? { ...a, read: true } : a)));
    } catch {
      // Offline or the server is busy: keep what is shown; the next try fixes it.
    } finally {
      busy.current = false;
    }
  }, []);

  useEffect(() => {
    // Both the laptop and the phone bell are in the page; only the one on screen asks.
    const tick = () => {
      if (document.visibilityState !== "visible") return;
      const button = document.querySelector<HTMLElement>(`[popovertarget="${id}"]`);
      if (!button || button.offsetParent === null) return;
      void refresh();
    };
    const timer = window.setInterval(tick, REFRESH_MS);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [id, refresh]);

  const markRead = (keys: string[]) => {
    if (keys.length === 0) return;
    const set = new Set(keys);
    for (const k of keys) readHere.current.add(k);
    setAlerts((list) => list.map((a) => (set.has(a.key) ? { ...a, read: true } : a)));
    void markAlertsRead(keys);
  };

  const unread = unreadCount(alerts);
  const badge = badgeText(unread);
  const shown = alerts.slice(0, BELL_MAX);

  return (
    <>
      <BellButton id={id} label={unread ? fill(text.notificationsNew, { count: unread }) : text.notifications} badge={badge} />
      <div
        id={id}
        ref={panel}
        popover="auto"
        role="dialog"
        aria-label={text.notifications}
        onToggle={(event) => {
          openUnderButton(event);
          if (event.newState === "open") void refresh();
        }}
        className="fixed inset-auto top-16 right-4 m-0 max-h-[min(36rem,calc(100dvh-5rem))] w-[min(26rem,calc(100vw-1rem))] flex-col rounded-card bg-surface text-charcoal shadow-sheet open:flex"
      >
        <div className="flex items-center justify-between gap-3 border-b border-divider px-4 pt-3 pb-2.5">
          <div>
            <p className="text-heading">{text.notifications}</p>
            {unread > 0 && <p className="text-caption text-text-muted">{fill(text.newCount, { count: unread })}</p>}
          </div>
          {unread > 0 && (
            <button
              type="button"
              onClick={() => markRead(unreadKeys(alerts))}
              className="shrink-0 rounded-control px-2.5 py-2 text-body-sm font-medium text-green hover:bg-green-tint"
            >
              {text.markAllRead}
            </button>
          )}
        </div>
        {alerts.length === 0 ? (
          <p className="px-4 py-4 text-body-sm text-text-muted">{text.noNotifications}</p>
        ) : (
          <ul className="min-h-0 flex-1 overflow-y-auto p-2">
            {shown.map((alert) => (
              <li key={alert.key}>
                <AlertItem
                  alert={alert}
                  text={text}
                  dates={dates}
                  onOpen={() => {
                    if (!alert.read) markRead([alert.key]);
                    panel.current?.hidePopover();
                  }}
                />
              </li>
            ))}
          </ul>
        )}
        {alerts.length > BELL_MAX && (
          <p className="border-t border-divider px-4 py-2.5 text-caption text-text-muted">
            {fill(text.alertsShowing, { shown: BELL_MAX, total: alerts.length })}
          </p>
        )}
      </div>
    </>
  );
}

const count = (n: number | null) => (n ?? 0).toLocaleString("en-IN");
const dayText = (day: string | null, dates: Dates) => {
  const ad = day ? parseDay(day) : null;
  return ad ? formatDay(ad, dates) : "—";
};

/** What one alert says: its label, colour, icon, and two lines. */
function describe(alert: Alert, text: Text, dates: Dates): { label: string; tone: string; Icon: LucideIcon; title: string; detail: string; when: string | null } {
  const name = alert.size ? `${alert.productName} · ${alert.size}` : (alert.productName ?? "—");
  const place = alert.placeName ?? "—";
  switch (alert.kind) {
    case "low":
      return { label: text.alertLow, tone: "bg-warning-bg text-warning", Icon: TriangleAlert, title: name,
        detail: fill(text.alertLowText, { left: count(alert.onHand), level: count(alert.lowAt) }), when: formatWhen(alert.since, dates) };
    case "out":
      return { label: text.alertOut, tone: "bg-danger-bg text-danger", Icon: PackageX, title: name,
        detail: text.alertOutText, when: formatWhen(alert.since, dates) };
    case "soon":
    case "expired":
      return {
        label: alert.kind === "soon" ? text.alertSoon : text.alertExpired,
        tone: alert.kind === "soon" ? "bg-warning-bg text-warning" : "bg-danger-bg text-danger",
        Icon: alert.kind === "soon" ? Clock : CircleAlert,
        title: name,
        detail: fill(alert.kind === "soon" ? text.alertSoonText : text.alertExpiredText, {
          batch: alert.batchNo ?? "—", left: count(alert.onHand), date: dayText(alert.expiresOn, dates),
        }),
        when: null,
      };
    case "writeoff":
      return {
        label: text.alertWriteOff, tone: "bg-card-sand-box text-card-sand-ink", Icon: PackageMinus, title: name,
        detail: fill(text.alertWriteOffText, {
          code: alert.refCode ?? "—", qty: count(alert.pieces),
          reason: alert.detail && alert.detail in text.alertReasons ? text.alertReasons[alert.detail as keyof Text["alertReasons"]] : "—",
          place,
        }),
        when: formatWhen(alert.since, dates),
      };
    case "count":
      return {
        label: text.alertCount, tone: "bg-card-blue-box text-card-blue-ink", Icon: ClipboardCheck,
        title: fill(text.alertCountTitle, { code: alert.refCode ?? "—" }),
        detail: fill(text.alertCountText, {
          place: alert.detail ? `${place} · ${alert.detail}` : place,
          differ: alert.pieces === 1 ? text.alertCountOne : fill(text.alertCountMany, { count: count(alert.pieces) }),
        }),
        when: formatWhen(alert.since, dates),
      };
    // Step C (T54): total = sent, received = counted, pieces = what he should have handed over.
    case "handover": {
      const sent = alert.total ?? 0, counted = alert.received ?? 0, should = alert.pieces ?? 0;
      const rs = (p: number) => formatRs(p / 100);
      return {
        label: text.alertHandover, tone: "bg-danger-bg text-danger", Icon: HandCoins,
        title: fill(text.alertHandoverTitle, { name: alert.detail ?? "—" }),
        detail: counted < sent ? fill(text.alertHandoverShort, { sent: rs(sent), counted: rs(counted), short: rs(sent - counted) })
          : counted > sent ? fill(text.alertHandoverMore, { sent: rs(sent), counted: rs(counted), more: rs(counted - sent) })
          : fill(text.alertHandoverOver, { sent: rs(sent), should: rs(should) }),
        when: formatWhen(alert.since, dates),
      };
    }
    case "holding":
      return {
        label: text.alertHolding, tone: "bg-warning-bg text-warning", Icon: Wallet,
        title: fill(text.alertHoldingTitle, { name: alert.detail ?? "—", days: count(alert.bills) }),
        detail: fill(text.alertHoldingText, { amount: formatRs((alert.total ?? 0) / 100) }),
        when: formatWhen(alert.since, dates),
      };
    // T58: the shop's name, the bill and the shop's own words.
    case "shopnote":
      return {
        label: text.alertShopNote, tone: "bg-danger-bg text-danger", Icon: MessageSquareWarning,
        title: fill(text.alertShopNoteTitle, { shop: place, code: alert.refCode ?? "—" }),
        detail: alert.detail ?? "", when: formatWhen(alert.since, dates),
      };
    case "sales": {
      const received = formatRs((alert.received ?? 0) / 100);
      return {
        label: text.alertSales, tone: "bg-good-bg text-good", Icon: ReceiptText,
        title: fill(alert.own ? text.alertMySalesTitle : text.alertSalesTitle, { place, date: dayText(alert.day, dates) }),
        // T38: sold and received apart; a day with only shops' payments says Received.
        detail: alert.bills ? fill(text.alertSalesText, { sold: formatRs((alert.total ?? 0) / 100), received }) : fill(text.alertReceivedText, { received }),
        when: null,
      };
    }
  }
}

function AlertItem({ alert, text, dates, onOpen }: { alert: Alert; text: Text; dates: Dates; onOpen: () => void }) {
  const { label, tone, Icon, title, detail, when } = describe(alert, text, dates);
  return (
    <Link
      href={alertHref(alert)}
      onClick={onOpen}
      className={`flex items-start gap-3 rounded-control px-2.5 py-2.5 hover:bg-surface-muted ${alert.read ? "" : "bg-ivory"}`}
    >
      {alert.photoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={alert.photoUrl} alt="" loading="lazy" decoding="async" className="size-11 shrink-0 rounded-control bg-surface-muted object-contain" />
      ) : (
        <span aria-hidden="true" className={`flex size-11 shrink-0 items-center justify-center rounded-control ${tone}`}>
          <Icon size={20} strokeWidth={1.9} />
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-caption ${tone}`}>
          <Icon size={12} strokeWidth={2.2} aria-hidden="true" />
          {label}
        </span>
        <span className={`mt-1 block text-body-sm ${alert.read ? "font-medium" : "font-semibold"}`}>{title}</span>
        <span className="block text-caption font-normal text-text-muted">{detail}</span>
        {when && <span className="block text-caption font-normal text-text-muted">{when}</span>}
      </span>
      {!alert.read && (
        <span className="mt-2 size-2.5 shrink-0 rounded-full bg-tangerine">
          <span className="sr-only">{text.unread}</span>
        </span>
      )}
    </Link>
  );
}
