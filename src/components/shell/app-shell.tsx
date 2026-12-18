import { Suspense, type ReactNode } from "react";
import { myBag } from "@/lib/agents";
import { loadMyAlerts } from "@/lib/alerts";
import { getCurrentUser } from "@/lib/auth";
import type { Dates } from "@/lib/dates";
import { messagesFor, type Messages } from "@/lib/i18n";
import { getDates } from "@/lib/i18n-server";
import { getMyPermissions } from "@/lib/permissions";
import { purchasesOn } from "@/lib/purchases";
import { canSeeStock, loadPlaces } from "@/lib/stock";
import { DisplaySync } from "./display-sync";
import { AGENT_MENU } from "./nav";
import type { ShellUser } from "./user";
import { PhoneNav } from "./phone-nav";
import { SideMenu } from "./side-menu";
import { TopBar } from "./top-bar";

/**
 * The frame around every app page, from the Dashboard mockup: green side menu and
 * top bar on a laptop, an icon rail on a tablet, top bar and bottom tabs on a phone.
 */
export async function AppShell({ children }: { children: ReactNode }) {
  // From the cookies, so the shell never waits on the database (T21).
  const { lang, cal } = await getDates();
  const { nav, shell, scan, expiry, stock } = messagesFor(lang);
  const scanText = { scan, expiry, units: { unitOne: stock.unitOne, unitMany: stock.unitMany } };
  // Not awaited: the person's name streams into the menu and top bar, so the
  // page itself never waits for it (Next.js guide: authentication-with-cache-components.md).
  const user = shellUser(shell);
  const allowed = menuPermissions();
  // The bell (T25), also streamed in.
  const alerts = loadMyAlerts();
  // The profile's language and calendar, streamed in to put the cookies right if they differ.
  const profileDisplay = myDisplay();

  return (
    <div lang={lang} className="min-h-dvh md:flex">
      <a
        href="#content"
        className="sr-only z-50 rounded-control bg-surface px-4 py-2 text-green shadow-sheet focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        {shell.skipToContent}
      </a>
      <Suspense fallback={null}>
        <DisplaySync profile={profileDisplay} cookie={{ lang, cal }} />
      </Suspense>
      <SideMenu nav={nav} shell={shell} user={user} allowed={allowed} variant="responsive" />
      <div className="min-w-0 flex-1">
        <TopBar shell={shell} lang={lang} cal={cal} user={user} alerts={alerts} scan={scanText} scanLabel={nav.scan} />
        <PhoneNav nav={nav} shell={shell} lang={lang} cal={cal} user={user} allowed={allowed} alerts={alerts} />
        <main id="content" className="px-4 pt-2 pb-24 md:px-5 md:pt-3 md:pb-6 lg:pr-4.5">
          {children}
        </main>
      </div>
    </div>
  );
}

/** The logged-in person as the shell shows them. Not logged in? getCurrentUser sends them to the login page. */
async function shellUser(shell: Messages["shell"]): Promise<ShellUser> {
  const me = await getCurrentUser();
  return { name: me.name, email: me.email, role: me.role === "super_admin" ? shell.superAdmin : shell.staff };
}

/** The person's language and calendar, from their profile (the record; the cookies are a copy). */
async function myDisplay(): Promise<Dates> {
  const { lang, cal } = await getCurrentUser();
  return { lang, cal };
}

/** Shown for a moment while the language is read, so the page doesn't jump. */
export function AppShellFallback() {
  return (
    <div className="min-h-dvh md:flex" aria-busy="true">
      <div className="sticky top-0 hidden h-dvh bg-green md:block md:w-18 lg:w-54" />
      <div className="h-14 md:hidden" />
      <div className="fixed inset-x-0 bottom-0 h-16 border-t border-divider bg-surface md:hidden" />
    </div>
  );
}

/**
 * What the person may do, for hiding menu items they can't use (T8). While
 * suppliers are switched off (T15), nobody may manage purchases, Prem Sir included.
 * Stock Transfer needs two places to move stock between (T30). An agent
 * (a live bag, T48) gets AGENT_MENU: their own short menu instead.
 */
async function menuPermissions(): Promise<string[]> {
  const [allowed, suppliersOn, places, seesStock, bag] = await Promise.all([getMyPermissions(), purchasesOn(), loadPlaces(), canSeeStock(), myBag()]);
  return [
    ...(bag ? [AGENT_MENU] : []),
    ...[...allowed].filter((key) => suppliersOn || key !== "purchase.manage"),
    ...(seesStock && places.length > 1 ? ["places.many"] : []),
  ];
}
