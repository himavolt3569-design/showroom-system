"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, use, useState } from "react";
import { ChevronDown, CirclePlay, Headset, LogOut } from "lucide-react";
import { logout } from "@/lib/auth-actions";
import type { Messages } from "@/lib/i18n";
import { Gate } from "./gate";
import { AGENT_MENU, AGENT_NAV, NAV, activeHref, isGroup, type NavGroup, type NavLink } from "./nav";
import { Avatar, type ShellUser } from "./user";

type Props = {
  nav: Messages["nav"];
  shell: Messages["shell"];
  /** The logged-in person, still on its way: only their spot at the bottom waits for it. */
  user: Promise<ShellUser>;
  /** The person's permissions, still on their way: hides menu items they can't use. */
  allowed: Promise<string[]>;
  /** "responsive": icon rail on a tablet, full menu on a laptop. "drawer": always full (phone). */
  variant: "responsive" | "drawer";
};

const ICON = { size: 22, strokeWidth: 1.9, "aria-hidden": true } as const;
/** The "Need Help?" line (developer, 2026-12-07). It can move to Settings later. */
const OFFICE_PHONE = "9849905408";
const item = "flex items-center gap-3.5 rounded-nav";
const row = `${item} h-10 px-3.5 text-nav`;
/** Active: the white pill with green text. Otherwise light text that brightens on hover. */
const state = (on: boolean) =>
  on ? "bg-white font-semibold text-green" : "text-on-green-muted hover:bg-white/10 hover:text-white";

export function SideMenu({ nav, shell, user, allowed, variant }: Props) {
  const drawer = variant === "drawer";
  // Classes that only apply to the tablet icon rail (md up to lg).
  const rail = drawer ? "" : "md:justify-center md:px-0 lg:justify-start lg:px-3.5";
  const label = drawer ? "" : "sr-only lg:not-sr-only";
  const fullOnly = drawer ? "flex" : "hidden lg:flex";

  return (
    <aside
      className={`flex flex-col bg-green px-2.5 pt-4 pb-3.5 text-white [&_:focus-visible]:outline-white ${
        drawer ? "min-h-full" : "sticky top-0 hidden h-dvh overflow-y-auto [scrollbar-width:none] md:flex md:w-18 lg:w-54"
      }`}
    >
      <Link href="/" className="flex flex-col items-center gap-1 text-center" aria-label="PasalPal">
        <Image src="/brand/app-icon.webp" alt="" width={60} height={53} priority className={`h-auto ${drawer ? "" : "md:w-10 lg:w-[60px]"}`} />
        <span className={`${label} text-[30px] leading-tight font-bold tracking-tight`} aria-hidden="true">
          <span className="text-white">pasal</span>
          <span className="text-tangerine">pal</span>
        </span>
        <span className={`${label} text-caption font-normal text-on-green-muted`}>{shell.tagline}</span>
      </Link>

      <nav aria-label={nav.mainMenu} className="mt-5.5 flex flex-col gap-0.5">
        {/* Waits for the permissions: an agent's menu is another list (T48). */}
        <Suspense fallback={null}>
          <MenuLinks nav={nav} allowed={allowed} rail={rail} label={label} drawer={drawer} />
        </Suspense>
      </nav>

      <div className={`${fullOnly} mx-1 mt-4 flex-col items-center gap-0.5 rounded-xl bg-white/10 px-3 py-3.5 text-center`}>
        <CirclePlay size={28} strokeWidth={1.9} aria-hidden="true" className="text-tangerine" />
        <p className="mt-1 text-nav font-semibold">{shell.guideTitle}</p>
        <p className="text-caption font-normal text-on-green-muted">{shell.guideText}</p>
        <Link href="/guide" className="mt-2 flex h-8 items-center rounded-full bg-white px-4.5 text-label font-semibold text-green">
          {shell.guideButton}
        </Link>
      </div>

      <a
        href={`tel:+977${OFFICE_PHONE}`}
        aria-label={`${shell.helpTitle} ${shell.helpText}: ${OFFICE_PHONE}`}
        className={`${fullOnly} mx-1 mt-2 items-center gap-2.5 rounded-nav px-1 py-1.5 hover:bg-white/10`}
      >
        <Headset size={26} strokeWidth={1.9} aria-hidden="true" />
        <div>
          <p className="text-label">{shell.helpTitle}</p>
          <p className="text-caption font-normal text-on-green-muted">{OFFICE_PHONE}</p>
        </div>
      </a>

      <div className={`mt-auto flex min-h-14 items-center gap-2.5 border-t border-white/16 px-1.5 pt-3.5 ${drawer ? "" : "md:justify-center lg:justify-start"}`}>
        <Suspense fallback={<span aria-hidden="true" className="size-10.5 rounded-full bg-white/20" />}>
          <MenuUser userPromise={user} shell={shell} drawer={drawer} />
        </Suspense>
      </div>
    </aside>
  );
}

function MenuLinks({ nav, allowed, rail, label, drawer }: { nav: Messages["nav"]; allowed: Promise<string[]>; rail: string; label: string; drawer: boolean }) {
  const pathname = usePathname();
  const agent = use(allowed).includes(AGENT_MENU);
  const active = activeHref(pathname, agent ? AGENT_NAV : undefined);
  return (agent ? AGENT_NAV : NAV).map((entry) =>
    isGroup(entry) ? (
      <MenuGroup key={entry.key} group={entry} nav={nav} active={active} rail={rail} drawer={drawer} allowed={allowed} />
    ) : (
      <Gate key={entry.key} link={entry} allowed={allowed}>
        <Link
          href={entry.href}
          aria-current={entry.href === active ? "page" : undefined}
          title={drawer ? undefined : nav[entry.key]}
          className={`${row} ${rail} ${state(entry.href === active)}`}
        >
          <entry.icon {...ICON} />
          <span className={label}>{nav[entry.key]}</span>
        </Link>
      </Gate>
    ),
  );
}

/** The logged-in person at the bottom of the menu, and Log out on a phone. */
function MenuUser({ userPromise, shell, drawer }: { userPromise: Promise<ShellUser>; shell: Messages["shell"]; drawer: boolean }) {
  const user = use(userPromise);
  return (
    <>
      <Avatar user={user} className="size-10.5 bg-white text-green" />
      <div className={`${drawer ? "" : "hidden lg:block"} min-w-0 flex-1`}>
        <p className="truncate text-body-sm font-semibold">{user.name}</p>
        <p className="text-caption font-normal text-on-green-muted">{user.role}</p>
      </div>
      {/* On a phone this menu is the only place to log out; on a laptop it's in the top bar. */}
      {drawer && (
        <form action={logout}>
          <button
            type="submit"
            className="flex h-11 items-center gap-2 rounded-full px-3.5 text-label text-white hover:bg-white/10"
          >
            <LogOut size={20} strokeWidth={1.9} aria-hidden="true" />
            {shell.logOut}
          </button>
        </form>
      )}
    </>
  );
}

type GroupProps = {
  group: NavGroup;
  nav: Messages["nav"];
  active: string | undefined;
  rail: string;
  drawer: boolean;
  allowed: Promise<string[]>;
};

function MenuGroup({ group, nav, active, rail, drawer, allowed }: GroupProps) {
  const holdsActive = group.children.some((child) => child.href === active);
  // Opens by itself when one of its pages is shown; a tap opens or closes it.
  const [toggled, setToggled] = useState<boolean | null>(null);
  const open = toggled ?? holdsActive;
  const listId = `menu-${group.key}`;

  return (
    <>
      {/* Tablet icon rail: no room for a sub-menu, so the icon goes to the first page. */}
      {!drawer && (
        <Link
          href={group.children[0].href}
          aria-current={holdsActive ? "page" : undefined}
          title={nav[group.key]}
          className={`${row} ${rail} lg:hidden ${state(holdsActive)}`}
        >
          <group.icon {...ICON} />
          <span className="sr-only">{nav[group.key]}</span>
        </Link>
      )}
      <button
        type="button"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setToggled(!open)}
        className={`${row} ${drawer ? "" : "hidden lg:flex"} w-full ${open ? "bg-white/14 text-white" : state(false)}`}
      >
        <group.icon {...ICON} />
        <span className="flex-1 text-left">{nav[group.key]}</span>
        <ChevronDown size={18} strokeWidth={1.9} aria-hidden="true" className={open ? "rotate-180" : ""} />
      </button>
      {open && (
        <ul id={listId} className={`${drawer ? "" : "hidden lg:flex"} flex-col gap-0.5`}>
          {group.children.map((child) => (
            <Gate key={child.key} link={child} allowed={allowed}>
              <li>
                <SubLink link={child} name={nav[child.key]} current={child.href === active} />
              </li>
            </Gate>
          ))}
        </ul>
      )}
    </>
  );
}

function SubLink({ link, name, current }: { link: NavLink; name: string; current: boolean }) {
  if (current) {
    return (
      <Link href={link.href} aria-current="page" className={`${item} ${state(true)} ml-2.5 h-8.5 px-3.5 text-body-sm`}>
        <link.icon size={18} strokeWidth={1.9} aria-hidden="true" />
        {name}
      </Link>
    );
  }
  return (
    <Link href={link.href} className={`${item} ${state(false)} h-8 pr-3.5 pl-13 text-body-sm`}>
      {name}
    </Link>
  );
}
