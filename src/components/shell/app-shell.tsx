import type { ReactNode } from "react";
import { messagesFor } from "@/lib/i18n";
import { getLang } from "@/lib/i18n-server";
import { PhoneNav } from "./phone-nav";
import { SideMenu } from "./side-menu";
import { TopBar } from "./top-bar";

/**
 * The frame around every app page, from the Dashboard mockup: green side menu and
 * top bar on a laptop, an icon rail on a tablet, top bar and bottom tabs on a phone.
 */
export async function AppShell({ children }: { children: ReactNode }) {
  const lang = await getLang();
  const { nav, shell } = messagesFor(lang);
  // Until login exists (T4), the shell shows the Super Admin.
  const user = { name: "Prem Sir", role: shell.superAdmin };

  return (
    <div lang={lang} className="min-h-dvh md:flex">
      <a
        href="#content"
        className="sr-only z-50 rounded-control bg-surface px-4 py-2 text-green shadow-sheet focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        {shell.skipToContent}
      </a>
      <SideMenu nav={nav} shell={shell} user={user} variant="responsive" />
      <div className="min-w-0 flex-1">
        <TopBar shell={shell} lang={lang} user={user} />
        <PhoneNav nav={nav} shell={shell} lang={lang} user={user} />
        <main id="content" className="px-4 pt-2 pb-24 md:px-5 md:pt-3 md:pb-6 lg:pr-4.5">
          {children}
        </main>
      </div>
    </div>
  );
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
