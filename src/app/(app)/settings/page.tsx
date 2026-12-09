import { Suspense } from "react";
import { PageSkeleton } from "@/components/coming-soon";
import { getCurrentUser } from "@/lib/auth";
import { messagesFor } from "@/lib/i18n";
import { getLang } from "@/lib/i18n-server";
import { purchasesOn } from "@/lib/purchases";
import { CompanySwitches } from "./company-switches";

// Settings → General (T15): rules for the whole company, one card. The first
// rule is "Suppliers and purchase bills"; printers (T16) and others join it.
// Everyone logged in can read them; only Super Admin changes them.

export default function GeneralSettingsPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <GeneralSettings />
    </Suspense>
  );
}

async function GeneralSettings() {
  const [me, lang, suppliersOn] = await Promise.all([getCurrentUser(), getLang(), purchasesOn()]);
  const { settings: text, nav } = messagesFor(lang);
  const isAdmin = me.role === "super_admin";

  return (
    <>
      <div className="mt-2 mb-4">
        <h1 className="text-title">{text.title}</h1>
        <p className="text-body-sm text-text-muted">{text.subtitle}</p>
      </div>
      <section aria-labelledby="company-rules" className="rounded-card bg-surface p-4 shadow-card md:p-5">
        <h2 id="company-rules" className="text-heading">{text.rulesTitle}</h2>
        {isAdmin ? (
          <CompanySwitches suppliersOn={suppliersOn} group={nav.purchase} text={text} />
        ) : (
          <>
            <dl className="mt-3 flex items-center justify-between gap-3 border-b border-divider pb-3 text-body-sm">
              <dt>
                <span className="block font-medium">{text.suppliersOn}</span>
                <span className="block text-caption text-text-muted">{text.suppliersOnNote}</span>
              </dt>
              <dd className="font-semibold">{suppliersOn ? text.isOn : text.isOff}</dd>
            </dl>
            <p className="mt-3 text-caption text-text-muted">{text.onlyAdmin}</p>
          </>
        )}
      </section>
    </>
  );
}
