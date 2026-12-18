import { History, Trash2 } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/coming-soon";
import { DateInput } from "@/components/date-input";
import { Select } from "@/components/select";
import { getCurrentUser } from "@/lib/auth";
import { addRecordNames, loadDeleted, loadLog, loadNames, LOG_LIMIT, type LogFilter, type Names } from "@/lib/audit";
import { changesOf, choiceLabel, fieldKey, groupEntries, type AuditRow, type Entry } from "@/lib/audit-rules";
import { formatWhen, type Dates } from "@/lib/dates";
import { formatRs } from "@/lib/format";
import { fill, LANG_NAMES, messagesFor, type Messages } from "@/lib/i18n";
import { getDates } from "@/lib/i18n-server";
import { isPermissionKey } from "@/lib/permission-rules";
import { can } from "@/lib/permissions";
import { isUuid } from "@/lib/staff";
import { primaryButton } from "../staff/staff-ui";
import { RestoreButton } from "./restore-button";
import { Title } from "@/components/visual";

// Records (T7): the change log (who changed what, old → new) and the Deleted
// items tab. Super Admin sees both; staff with "See the change log" see the log.
// Filters are a plain GET form, so a filtered view can be bookmarked or shared.

export default function RecordsPage({ searchParams }: PageProps<"/settings/records">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <RecordsContent searchParams={searchParams} />
    </Suspense>
  );
}

type Text = Messages["records"];
type Stock = Messages["stock"];

const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) || undefined;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

async function RecordsContent({ searchParams }: Pick<PageProps<"/settings/records">, "searchParams">) {
  const [me, dates, params] = await Promise.all([getCurrentUser(), getDates(), searchParams]);
  const messages = messagesFor(dates.lang);
  const { nav, records: text } = messages;
  const isSuperAdmin = me.role === "super_admin";
  const canSeeLog = isSuperAdmin || (await can("records.view"));
  const tab = one(params.tab) === "deleted" ? "deleted" : "log";

  const person = one(params.person);
  const from = one(params.from);
  const to = one(params.to);
  const filter: LogFilter = {
    person: person === "system" || (person && isUuid(person)) ? person : undefined,
    from: from && DAY.test(from) ? from : undefined,
    to: to && DAY.test(to) ? to : undefined,
  };

  const header = (
    <div className="mt-2 mb-4">
      <Title path="/settings/records" className="text-title">{nav.records}</Title>
      <p className="text-body-sm text-text-muted">{text.subtitle}</p>
    </div>
  );

  if (!canSeeLog || (tab === "deleted" && !isSuperAdmin)) {
    return (
      <>
        {header}
        <section className="rounded-card bg-surface p-6 shadow-card">
          <p className="text-body text-text-muted">{canSeeLog ? text.deletedOnlySuperAdmin : text.noAccess}</p>
        </section>
      </>
    );
  }

  const names = await loadNames();
  const tabClass = (active: boolean) =>
    `inline-flex h-10 items-center gap-2 rounded-control px-4 text-body-sm font-semibold ${active ? "bg-green text-white" : "text-green hover:bg-green-tint"}`;

  return (
    <>
      {header}

      {isSuperAdmin && (
        <nav aria-label={nav.records} className="mb-4 flex gap-2">
          <Link href="/settings/records" aria-current={tab === "log" ? "page" : undefined} className={tabClass(tab === "log")}>
            <History size={18} strokeWidth={1.9} aria-hidden="true" />
            {text.tabLog}
          </Link>
          <Link href="/settings/records?tab=deleted" aria-current={tab === "deleted" ? "page" : undefined} className={tabClass(tab === "deleted")}>
            <Trash2 size={18} strokeWidth={1.9} aria-hidden="true" />
            {text.tabDeleted}
          </Link>
        </nav>
      )}

      <section className="rounded-card bg-surface px-4 py-3.5 shadow-card md:px-5">
        <Filters tab={tab} filter={filter} names={names} dates={dates} text={text} dateText={messages.dates} />
        {tab === "log" ? (
          <LogList filter={filter} names={names} dates={dates} messages={messages} />
        ) : (
          <DeletedList filter={filter} names={names} dates={dates} messages={messages} />
        )}
      </section>
    </>
  );
}

const field = "h-11 w-full rounded-control border border-input-border bg-surface px-3 text-body-sm";

function Filters({ tab, filter, names, dates, text, dateText }: {
  tab: string; filter: LogFilter; names: Names; dates: Dates; text: Text; dateText: Messages["dates"];
}) {
  const people = [...names.people].sort((a, b) => a[1].localeCompare(b[1]));
  // BS: three dropdowns per date need more room, so the dates get a row of their own.
  const bs = dates.cal === "bs";
  return (
    <form method="get" className={`grid grid-cols-2 gap-3 border-b border-divider pb-4 ${bs ? "" : "lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)_auto]"}`}>
      {tab === "deleted" && <input type="hidden" name="tab" value="deleted" />}
      <div className={`col-span-2 ${bs ? "" : "lg:col-span-1"}`}>
        <label htmlFor="records-person" className="text-label">{text.person}</label>
        <Select
          id="records-person"
          name="person"
          size="sm"
          className="mt-1"
          defaultValue={filter.person ?? ""}
          options={[
            { value: "", label: text.everyone },
            ...people.map(([id, name]) => ({ value: id, label: name })),
            { value: "system", label: text.system },
          ]}
        />
      </div>
      {(["from", "to"] as const).map((key) => (
        <div key={key} className={bs ? "col-span-2 sm:col-span-1" : ""}>
          <label id={`records-${key}-label`} htmlFor={`records-${key}`} className="text-label">{text[key]}</label>
          <div className="mt-1">
            {/* key: start again when the address changes (Clear, back), not keep the old pick. */}
            <DateInput key={filter[key] ?? ""} id={`records-${key}`} labelId={`records-${key}-label`} name={key} defaultValue={filter[key] ?? ""} allowEmpty dates={dates} text={dateText} className={field} />
          </div>
        </div>
      ))}
      <div className={`col-span-2 flex items-end gap-2 ${bs ? "" : "lg:col-span-1"}`}>
        <button type="submit" className={`${primaryButton} flex-1 lg:flex-none`}>{text.show}</button>
        <Link href={tab === "deleted" ? "/settings/records?tab=deleted" : "/settings/records"} className="inline-flex h-12 items-center px-3 text-body-sm font-semibold text-green hover:underline md:h-10">
          {text.clear}
        </Link>
      </div>
    </form>
  );
}

const when = formatWhen;

type ListProps = { filter: LogFilter; names: Names; dates: Dates; messages: Messages };

async function LogList({ filter, names, dates, messages }: ListProps) {
  const { records: text } = messages;
  const { rows, more } = await loadLog(filter);
  const entries = groupEntries(rows);
  const named = await addRecordNames(names, rows);

  if (!entries.length) return <p className="py-6 text-body-sm text-text-muted">{text.noEntries}</p>;

  return (
    <>
      <div className="grid grid-cols-[11rem_10rem_minmax(0,1fr)] gap-4 border-b border-divider px-1 py-2 text-label font-semibold max-md:hidden">
        <span>{text.when}</span>
        <span>{text.who}</span>
        <span>{text.what}</span>
      </div>
      <ol>
        {entries.map((entry) => (
          <LogEntry key={entry.rows[0].id} entry={entry} names={named} dates={dates} messages={messages} />
        ))}
      </ol>
      {more && <p className="pt-3 text-caption text-text-muted">{fill(text.more, { count: LOG_LIMIT })}</p>}
    </>
  );
}

function LogEntry({ entry, names, dates, messages }: { entry: Entry; names: Names; dates: Dates; messages: Messages }) {
  const { records: text, stock, shell } = messages;
  const row = entry.rows[0];
  const who = row.actorId ? (names.people.get(row.actorId) ?? "—") : text.system;
  const changes = entry.rows.length === 1 ? changesOf(row) : [];
  const table = row.table in text.tables ? text.tables[row.table as keyof Text["tables"]] : row.table;

  return (
    <li className="grid gap-1 border-b border-divider px-1 py-3 last:border-b-0 md:grid-cols-[11rem_10rem_minmax(0,1fr)] md:gap-4">
      <span className="text-caption text-text-muted md:text-body-sm">{when(row.at, dates)}</span>
      <span className="text-body-sm font-medium">{who}</span>
      <span className="min-w-0 text-body-sm">
        <span className="block">
          <span className="text-text-muted">{text.actions[row.action]} · {table}: </span>
          <span className="font-medium">{rowLabel(entry, names, messages)}</span>
        </span>
        {changes.length > 0 && (
          <ul className="mt-1 flex flex-col gap-0.5">
            {changes.map((c) => (
              <li key={c.field} className="break-words">
                <span className="text-text-muted">{fieldLabel(fieldKey(row.table, c.field), text)}: </span>
                {/* A new photo has no readable "before"; just say it changed. */}
                {row.action === "insert" || (c.field === "photo_path" && c.to) ? (
                  <span>{showValue(c.field, c.to, names, text, stock, shell)}</span>
                ) : (
                  <>
                    <span className="text-text-muted line-through decoration-1">{showValue(c.field, c.from, names, text, stock, shell)}</span>
                    <span aria-hidden="true"> → </span>
                    <span className="sr-only"> to </span>
                    <span className="font-medium">{showValue(c.field, c.to, names, text, stock, shell)}</span>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </span>
    </li>
  );
}

function permissionLabel(key: unknown, messages: Messages): string {
  return isPermissionKey(key) ? messages.permissions.keys[key] : String(key ?? "");
}

/** Which thing a log line is about, in words. */
function rowLabel(entry: Entry, names: Names, messages: Messages): string {
  const row: AuditRow = entry.rows[0];
  const key = row.rowKey;
  const id = (v: unknown) => (typeof v === "string" ? v : "");
  const roleName = names.roles.get(id(key.role_id)) ?? "—";
  const personName = names.people.get(id(key.profile_id)) ?? "—";
  const many = entry.rows.length > 1 ? fill(messages.records.manySwitches, { count: entry.rows.length }) : null;
  switch (row.table) {
    case "profiles":
      return names.people.get(id(key.id)) ?? String(row.newValues?.full_name ?? row.oldValues?.full_name ?? "—");
    case "roles":
      return names.roles.get(id(key.id)) ?? String(row.newValues?.name ?? "—");
    case "role_permissions":
      return `${roleName} · ${many ?? permissionLabel(key.permission_key, messages)}`;
    case "person_permissions":
      return `${personName} · ${many ?? permissionLabel(key.permission_key, messages)}`;
    case "feature_switches":
      return many ?? permissionLabel(key.permission_key, messages);
    case "categories":
    case "sub_categories":
    case "brands":
    case "products":
    case "product_variants":
    case "product_batches":
      return names.catalog.get(id(key.id)) ?? String(row.newValues?.name ?? row.oldValues?.name ?? "—");
    case "locations":
      return names.catalog.get(id(key.id)) ?? String(row.newValues?.name ?? "—");
    case "stock_movements": {
      // One stock line (T13): the size, and how many in or out.
      const qty = Number(row.newValues?.qty ?? 0);
      return `${names.catalog.get(id(row.newValues?.variant_id)) ?? "—"} · ${qty > 0 ? "+" : "−"}${Math.abs(qty)}`;
    }
    case "product_costs":
      // Super Admin-only lines (T11): RLS shows them to him alone.
      return names.catalog.get(id(key.variant_id)) ?? "—";
    case "company_settings":
      return messages.settings.title;
    case "suppliers":
    case "shops":
    case "shop_documents":
    case "purchase_bills":
      return names.catalog.get(id(key.id)) ?? String(row.newValues?.name ?? row.oldValues?.name ?? "—");
    case "purchase_bill_items": {
      // One item on a bill (T15): the bill, the size and how many.
      const v = row.newValues ?? row.oldValues;
      return `${names.catalog.get(id(v?.bill_id)) ?? "—"} · ${names.catalog.get(id(v?.variant_id)) ?? "—"} × ${Number(v?.qty ?? 0)}`;
    }
    case "shop_payments": {
      // A shop's payment or money given back (T33): "Sharma Kirana · Rs 500".
      const v = row.newValues ?? row.oldValues;
      return `${names.catalog.get(id(v?.shop_id)) ?? "—"}${v?.amount_paisa ? ` · ${formatRs(Number(v.amount_paisa) / 100)}` : ""}`;
    }
    case "supplier_payments": {
      const v = row.newValues ?? row.oldValues;
      return `${names.catalog.get(id(v?.supplier_id)) ?? "—"}${v?.amount_paisa ? ` · ${formatRs(Number(v.amount_paisa) / 100)}` : ""}`;
    }
    case "stock_transfers":
      // A transfer slip (T23): "TR0001 (Main warehouse → Showroom)".
      return names.catalog.get(id(key.id)) ?? String(row.newValues?.code ?? "—");
    case "stock_transfer_items": {
      const v = row.newValues ?? row.oldValues;
      return `${names.catalog.get(id(v?.transfer_id)) ?? "—"} · ${names.catalog.get(id(v?.variant_id)) ?? "—"} × ${Number(v?.qty ?? 0)}`;
    }
    case "sales":
      // A counter sale (T23b): "S0001 (Showroom)".
      return names.catalog.get(id(key.id)) ?? String(row.newValues?.code ?? "—");
    case "sale_items": {
      const v = row.newValues ?? row.oldValues;
      return `${names.catalog.get(id(v?.sale_id)) ?? "—"} · ${names.catalog.get(id(v?.variant_id)) ?? "—"} × ${Number(v?.qty ?? 0)}`;
    }
    case "sale_payments": {
      const v = row.newValues ?? row.oldValues;
      return `${names.catalog.get(id(v?.sale_id)) ?? "—"}${v?.amount_paisa ? ` · ${formatRs(Number(v.amount_paisa) / 100)}` : ""}`;
    }
    default:
      return JSON.stringify(key);
  }
}

function fieldLabel(field: string, text: Text): string {
  return field in text.fields ? text.fields[field as keyof Text["fields"]] : field;
}

function showValue(field: string, value: unknown, names: Names, text: Text, stock: Stock, shell: Messages["shell"]): string {
  if (field === "allowed") return value === null ? text.followRole : value ? text.on : text.off;
  if (["is_on", "is_active", "suppliers_on", "sales_vat_on", "selling_on", "vat_on", "credit_on"].includes(field)) return value ? text.on : text.off;
  if (field === "with_vat" || field === "vat_charged") return value ? text.yes : text.no;
  if (field === "must_change_password" || field === "is_main") return value ? text.yes : text.no;
  if (value === null || value === undefined || value === "") return text.empty;
  const choice = choiceLabel(field, value, { langs: LANG_NAMES, cals: { bs: shell.calBs, ad: shell.calAd } });
  if (choice) return choice;
  if (field === "role_id") return names.roles.get(String(value)) ?? "—";
  if (["category_id", "sub_category_id", "brand_id", "product_id", "variant_id", "batch_id", "location_id", "shop_id", "supplier_id", "bill_id",
    "from_location_id", "to_location_id", "transfer_id", "sale_id"].includes(field)) return names.catalog.get(String(value)) ?? "—";
  if (field === "kind" && typeof value === "string" && value in stock.kinds) return stock.kinds[value as keyof Stock["kinds"]];
  if (field === "kind" && typeof value === "string" && value in text.shopKinds) return text.shopKinds[value as keyof Text["shopKinds"]];
  if (field === "reason" && typeof value === "string" && value in stock.reasonShort) return stock.reasonShort[value as keyof Stock["reasonShort"]];
  if (field.endsWith("_paisa")) return formatRs(Number(value) / 100);
  if (["cancelled_by", "created_by", "sold_by", "over_limit_by", "agent_id"].includes(field)) return names.people.get(String(value)) ?? "—";
  if (["commission_pct", "shop_pct", "price_pct"].includes(field)) return `${value}%`;
  if (field === "qty_prices") {
    const sets = Array.isArray(value) ? (value as { qty: number; price: number }[]) : [];
    return sets.length ? sets.map((s) => fill(text.setPrice, { qty: s.qty, price: formatRs(s.price / 100) })).join(", ") : text.empty;
  }
  if (field === "photo_path" || field === "path") return text.newPhoto;
  return String(value);
}

async function DeletedList({ filter, names, dates, messages }: ListProps) {
  const { records: text } = messages;
  const items = await loadDeleted(filter);
  if (!items.length) return <p className="py-6 text-body-sm text-text-muted">{text.noDeleted}</p>;

  return (
    <ul>
      {items.map((item) => {
        const table = item.table in text.tables ? text.tables[item.table as keyof Text["tables"]] : item.table;
        const by = item.deletedBy ? (names.people.get(item.deletedBy) ?? "—") : text.system;
        return (
          <li key={`${item.table}:${item.id}`} className="flex flex-wrap items-center gap-3 border-b border-divider px-1 py-3 last:border-b-0">
            <span className="min-w-0 flex-1">
              <span className="block text-body font-medium">{item.label}</span>
              <span className="block text-caption text-text-muted">
                {table} · {fill(text.deletedBy, { name: by })} · {when(item.deletedAt, dates)}
              </span>
            </span>
            <RestoreButton table={item.table} id={item.id} label={item.label} text={text} />
          </li>
        );
      })}
    </ul>
  );
}
