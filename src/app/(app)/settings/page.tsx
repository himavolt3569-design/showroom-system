import { Suspense } from "react";
import { PageSkeleton } from "@/components/coming-soon";
import { clockText } from "@/lib/alert-rules";
import { loadAgentCashDays } from "@/lib/agent-money";
import { loadSummaryTime } from "@/lib/alerts";
import { getCurrentUser } from "@/lib/auth";
import { fill, messagesFor } from "@/lib/i18n";
import { getLang } from "@/lib/i18n-server";
import { loadPrinterSwitches } from "@/lib/labels";
import { purchasesOn } from "@/lib/purchases";
import { loadCompany, salesVatOn } from "@/lib/sales";
import { can } from "@/lib/permissions";
import { normalShopPct } from "@/lib/shops";
import { loadPlaces } from "@/lib/stock";
import { CompanyDetailsForm } from "./company-details";
import { CompanySwitches } from "./company-switches";
import { ShopPricesCard } from "./shop-prices";
import { AgentDaysSetting, SummaryTimeSetting } from "./summary-time";
import { placeRows, printerRows, salesRows } from "./settings-ui";
import { Title } from "@/components/visual";

// Settings → General (T15): rules for the whole company, one card. The first
// rule is "Suppliers and purchase bills", then VAT on sales and each place's
// switches (T23), then the printers (T16). Below it, the company's details
// for receipts (T23c), then when the bell shows the daily sales summary (T25).
// Everyone logged in can read them; only Super Admin changes them. The Shop
// prices card (T34) is only for people allowed to "Change prices".

export default function GeneralSettingsPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <GeneralSettings />
    </Suspense>
  );
}

async function GeneralSettings() {
  const [me, lang, suppliersOn, printers, vatOn, places, company, summaryTime, canPrice, agentDays] = await Promise.all([
    getCurrentUser(), getLang(), purchasesOn(), loadPrinterSwitches(), salesVatOn(), loadPlaces(), loadCompany(), loadSummaryTime(), can("prices.edit"),
    loadAgentCashDays(),
  ]);
  const { settings: text, nav } = messagesFor(lang);
  const isAdmin = me.role === "super_admin";

  return (
    <>
      <div className="mt-2 mb-4">
        <Title path="/settings" className="text-title">{text.title}</Title>
        <p className="text-body-sm text-text-muted">{text.subtitle}</p>
      </div>
      <section aria-labelledby="company-rules" className="rounded-card bg-surface p-4 shadow-card md:p-5">
        <h2 id="company-rules" className="text-heading">{text.rulesTitle}</h2>
        {isAdmin ? (
          <CompanySwitches suppliersOn={suppliersOn} printers={printers} vatOn={vatOn} places={places} group={nav.purchase} text={text} />
        ) : (
          <>
            {[{ title: nav.purchase, rows: [{ key: "suppliers_on", label: text.suppliersOn, on: suppliersOn, note: text.suppliersOnNote }] },
              { title: text.salesTitle, rows: salesRows(vatOn, text) },
              { title: text.placesTitle, rows: placeRows(places, vatOn, text) },
              { title: text.printersTitle, rows: printerRows(printers, text) }].map((group) => (
              <div key={group.title} className="mt-3">
                <h3 className="text-label font-semibold text-text-muted">{group.title}</h3>
                {group.rows.map((row) => (
                  <dl key={row.key} className="mt-2 flex items-center justify-between gap-3 border-b border-divider pb-3 text-body-sm">
                    <dt>
                      <span className="block font-medium">{row.label}</span>
                      <span className="block text-caption text-text-muted">{row.note}</span>
                    </dt>
                    <dd className="font-semibold">{row.on ? text.isOn : text.isOff}</dd>
                  </dl>
                ))}
              </div>
            ))}
            <p className="mt-3 text-caption text-text-muted">{text.onlyAdmin}</p>
          </>
        )}
      </section>

      {canPrice && <ShopPricesCard pct={await normalShopPct()} text={text} />}

      <section aria-labelledby="company-details" className="mt-4 rounded-card bg-surface p-4 shadow-card md:p-5">
        <h2 id="company-details" className="text-heading">{text.companyTitle}</h2>
        <p className="text-body-sm text-text-muted">{text.companyNote}</p>
        {isAdmin ? (
          <CompanyDetailsForm company={company} text={text} />
        ) : (
          <>
            <dl className="mt-3 grid gap-2 text-body-sm md:grid-cols-2">
              {[[text.companyName, company.name], [text.companyPhone, company.phone], [text.companyAddress, company.address], [text.companyPan, company.pan]].map(([label, value]) => (
                <div key={label} className="border-b border-divider pb-2">
                  <dt className="text-caption text-text-muted">{label}</dt>
                  <dd className="font-medium">{value ?? text.companyNotSet}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-3 text-caption text-text-muted">{text.onlyAdmin}</p>
          </>
        )}
      </section>

      <section aria-labelledby="bell-alerts" className="mt-4 rounded-card bg-surface p-4 shadow-card md:p-5">
        <h2 id="bell-alerts" className="text-heading">{text.alertsTitle}</h2>
        <p className="text-body-sm text-text-muted">{text.alertsNote}</p>
        {isAdmin ? (
          <>
            <SummaryTimeSetting value={summaryTime} text={text} />
            <AgentDaysSetting value={agentDays} text={text} />
          </>
        ) : (
          <>
            <dl className="mt-3 flex items-center justify-between gap-3 border-b border-divider pb-3 text-body-sm">
              <dt>
                <span className="block font-medium">{text.summaryTime}</span>
                <span className="block text-caption text-text-muted">{text.summaryTimeNote}</span>
              </dt>
              <dd className="font-semibold whitespace-nowrap">{summaryTime ? fill(text.summaryAt, { time: clockText(summaryTime) }) : text.summaryNextMorning}</dd>
            </dl>
            <dl className="mt-3 flex items-center justify-between gap-3 border-b border-divider pb-3 text-body-sm">
              <dt>
                <span className="block font-medium">{text.agentDays}</span>
                <span className="block text-caption text-text-muted">{text.agentDaysNote}</span>
              </dt>
              <dd className="font-semibold whitespace-nowrap">{agentDays} {text.agentDaysUnit}</dd>
            </dl>
            <p className="mt-3 text-caption text-text-muted">{text.onlyAdmin}</p>
          </>
        )}
      </section>
    </>
  );
}
