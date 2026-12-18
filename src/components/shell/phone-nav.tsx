"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, use, useEffect, useRef } from "react";
import { Ellipsis, ScanBarcode, X } from "lucide-react";
import type { Cal } from "@/lib/dates";
import type { Lang, Messages } from "@/lib/i18n";
import { Gate } from "./gate";
import { AGENT_MENU, AGENT_NAV, AGENT_TABS, ALL_LINKS, TAB_KEYS, activeHref, findLink, type NavLink } from "./nav";
import { LanguageSwitch } from "./language-switch";
import type { Alert } from "@/lib/alert-rules";
import { NotificationsBell } from "./notifications";
import { SideMenu } from "./side-menu";
import type { ShellUser } from "./user";

type Props = { nav: Messages["nav"]; shell: Messages["shell"]; lang: Lang; cal: Cal; user: Promise<ShellUser>; allowed: Promise<string[]>; alerts: Promise<Alert[]> };

/**
 * Phone layout (under 768px, DESIGN-SYSTEM.md section 8): an ivory top bar with
 * the logo icon, screen title and bell; white bottom tabs; and the green side
 * menu sliding out from "More".
 */
export function PhoneNav({ nav, shell, lang, cal, user, allowed, alerts }: Props) {
  const pathname = usePathname();
  const drawer = useRef<HTMLDialogElement>(null);

  // Close the menu once a page in it is opened.
  useEffect(() => drawer.current?.close(), [pathname]);

  return (
    <>
      <header className="sticky top-0 z-20 flex h-14 items-center gap-3 bg-ivory px-4 md:hidden">
        <Link href="/" aria-label="PasalPal" className="shrink-0">
          <Image src="/brand/mark.webp" alt="" width={38} height={28} priority />
        </Link>
        <p className="min-w-0 flex-1 truncate text-heading">
          <Suspense fallback={null}><ScreenTitle nav={nav} pathname={pathname} allowed={allowed} /></Suspense>
        </p>
        <Link
          href="/scan"
          aria-label={shell.scan}
          aria-current={pathname === "/scan" ? "page" : undefined}
          className="flex size-10 shrink-0 items-center justify-center rounded-full bg-green text-white"
        >
          <ScanBarcode size={22} strokeWidth={1.9} aria-hidden="true" />
        </Link>
        <LanguageSwitch lang={lang} cal={cal} text={shell} size="compact" id="language-phone" />
        <NotificationsBell alerts={alerts} text={shell} dates={{ lang, cal }} id="notifications-phone" />
      </header>

      <nav
        aria-label={nav.mainMenu}
        className="fixed inset-x-0 bottom-0 z-20 flex border-t border-divider bg-surface pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        <Suspense fallback={null}><Tabs nav={nav} pathname={pathname} allowed={allowed} /></Suspense>
        <button
          type="button"
          onClick={() => drawer.current?.showModal()}
          aria-haspopup="dialog"
          className="flex h-16 min-w-0 flex-1 flex-col items-center justify-center gap-1 text-caption font-normal text-text-muted"
        >
          <Ellipsis size={24} strokeWidth={1.9} aria-hidden="true" />
          {nav.more}
        </button>
      </nav>

      <dialog
        ref={drawer}
        aria-label={nav.mainMenu}
        onClick={(event) => event.target === drawer.current && drawer.current.close()}
        className="m-0 h-dvh max-h-none w-72 max-w-[85vw] -translate-x-full overflow-y-auto bg-green p-0 transition-transform duration-200 ease-out backdrop:bg-charcoal/40 open:translate-x-0 starting:open:-translate-x-full"
      >
        <button
          type="button"
          onClick={() => drawer.current?.close()}
          aria-label={shell.closeMenu}
          className="absolute top-3 right-3 z-10 flex size-11 items-center justify-center rounded-full text-white hover:bg-white/10 focus-visible:outline-white"
        >
          <X size={24} strokeWidth={1.9} aria-hidden="true" />
        </button>
        <SideMenu nav={nav} shell={shell} user={user} allowed={allowed} variant="drawer" />
      </dialog>
    </>
  );
}

/** The office's links, or an agent's (T48). */
function linksFor(allowed: string[]): { links: NavLink[] | undefined; tabs: NavLink[] } {
  return allowed.includes(AGENT_MENU)
    ? { links: AGENT_NAV, tabs: AGENT_TABS }
    : { links: undefined, tabs: TAB_KEYS.map(findLink) };
}

function ScreenTitle({ nav, pathname, allowed }: { nav: Messages["nav"]; pathname: string; allowed: Promise<string[]> }) {
  const { links } = linksFor(use(allowed));
  const active = activeHref(pathname, links);
  const current = (links ?? ALL_LINKS).find((link) => link.href === active);
  return current ? nav[current.key] : "";
}

function Tabs({ nav, pathname, allowed }: { nav: Messages["nav"]; pathname: string; allowed: Promise<string[]> }) {
  const { links, tabs } = linksFor(use(allowed));
  const active = activeHref(pathname, links);
  return tabs.map((link) => {
    const on = link.href === active;
    return (
      <Gate key={link.key} link={link} allowed={allowed}>
        <Link
          href={link.href}
          aria-current={on ? "page" : undefined}
          className={`flex h-16 min-w-0 flex-1 flex-col items-center justify-center gap-1 text-caption ${on ? "font-semibold text-green" : "font-normal text-text-muted"}`}
        >
          <link.icon size={24} strokeWidth={on ? 2.2 : 1.9} aria-hidden="true" />
          <span className="max-w-full truncate px-1">{link.key === "dashboard" ? nav.home : link.key === "reportsOverview" ? nav.reports : nav[link.key]}</span>
        </Link>
      </Gate>
    );
  });
}
