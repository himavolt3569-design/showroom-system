import type { ReactNode } from "react";
import { loadMyAlerts } from "@/lib/alerts";
import { getCurrentUser } from "@/lib/auth";
import { messagesFor, type Messages } from "@/lib/i18n";
import { getLang } from "@/lib/i18n-server";
import { getMyPermissions } from "@/lib/permissions";
import { purchasesOn } from "@/lib/purchases";
import type { ShellUser } from "./user";
import { PhoneNav } from "./phone-nav";
import { SideMenu } from "./side-menu";
import { TopBar } from "./top-bar";

/**
 * The frame around every app page, from the Dashboard mockup: green side menu and
 * top bar on a laptop, an icon rail on a tablet, top bar and bottom tabs on a phone.
 */
export async function AppShell({ children }: { children: ReactNode }) {
  const lang = await getLang();
  const { nav, shell, scan, expiry, stock } = messagesFor(lang);
  const scanText = { scan, expiry, units: { unitOne: stock.unitOne, unitMany: stock.unitMany } };
  // Not awaited: the person's name streams into the menu and top bar, so the
  // page itself never waits for it (Next.js guide: authentication-with-cache-components.md).
  const user = shellUser(shell);
  const allowed = menuPermissions();
  // The bell (T25), also streamed in.
  const alerts = loadMyAlerts();

  return (
    <div lang={lang} className="min-h-dvh md:flex">
      <a
        href="#content"
        className="sr-only z-50 rounded-control bg-surface px-4 py-2 text-green shadow-sheet focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        {shell.skipToContent}
      </a>
      <SideMenu nav={nav} shell={shell} user={user} allowed={allowed} variant="responsive" />
      <div className="min-w-0 flex-1">
        <TopBar shell={shell} lang={lang} user={user} alerts={alerts} scan={scanText} scanLabel={nav.scan} />
        <PhoneNav nav={nav} shell={shell} lang={lang} user={user} allowed={allowed} alerts={alerts} />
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
 */
async function menuPermissions(): Promise<string[]> {
  const [allowed, suppliersOn] = await Promise.all([getMyPermissions(), purchasesOn()]);
  return [...allowed].filter((key) => suppliersOn || key !== "purchase.manage");
}
