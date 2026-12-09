"use client";

import { Bell, ChevronDown, ExternalLink, LogOut, ScanBarcode, Search, X } from "lucide-react";
import Link from "next/link";
import { Suspense, use, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ScanPanel, type ScanPanelText } from "@/components/scanner/scan-panel";
import { logout } from "@/lib/auth-actions";
import type { Lang, Messages } from "@/lib/i18n";
import { LanguageSwitch } from "./language-switch";
import { openUnderButton } from "./popover";
import { Avatar, type ShellUser } from "./user";

type Props = { shell: Messages["shell"]; lang: Lang; user: Promise<ShellUser>; scan: ScanPanelText; scanLabel: string };

/** The laptop and tablet top bar from the Dashboard mockup. */
export function TopBar({ shell, lang, user, scan, scanLabel }: Props) {
  return (
    <header className="hidden min-h-12.5 items-center gap-5 px-5 pt-3 md:flex lg:pr-4.5">
      <SearchBox placeholder={shell.search} />
      <ScanButton label={scanLabel} title={shell.scan} text={scan} lang={lang} />
      <div className="ml-auto flex shrink-0 items-center gap-4 whitespace-nowrap lg:gap-6.5">
        <OnlineStatus online={shell.online} offline={shell.offline} />
        <NotificationsBell title={shell.notifications} empty={shell.noNotifications} id="notifications" />
        <LanguageSwitch lang={lang} title={shell.language} size="full" id="language" />
        <Suspense fallback={<span aria-hidden="true" className="size-11.5 rounded-full bg-divider" />}>
          <UserMenu userPromise={user} shell={shell} />
        </Suspense>
      </div>
    </header>
  );
}

/** The person in the top right. A click opens their name, email and Log out. */
function UserMenu({ userPromise, shell }: { userPromise: Promise<ShellUser>; shell: Messages["shell"] }) {
  const user = use(userPromise);
  return (
    <>
      <button
        type="button"
        popoverTarget="user-menu"
        aria-label={`${shell.account}: ${user.name}`}
        className="flex items-center gap-2.5 rounded-control p-1 text-left hover:bg-surface-muted"
      >
        <Avatar user={user} className="size-11.5 bg-green text-white" />
        <span className="hidden xl:block">
          <span className="block text-body font-semibold">{user.name}</span>
          <span className="block text-caption font-normal text-text-muted">{user.role}</span>
        </span>
        <ChevronDown size={18} strokeWidth={1.9} aria-hidden="true" className="hidden xl:block" />
      </button>
      <div
        id="user-menu"
        popover="auto"
        onToggle={openUnderButton}
        className="fixed inset-auto top-16 right-4 m-0 w-72 rounded-card bg-surface p-2 text-charcoal shadow-sheet"
      >
        <div className="border-b border-divider px-3 pt-2 pb-3">
          <p className="truncate text-body font-semibold">{user.name}</p>
          <p className="truncate text-body-sm text-text-muted">{user.email}</p>
          <p className="text-caption text-text-muted">{user.role}</p>
        </div>
        <form action={logout} className="pt-1">
          <button type="submit" className="flex h-11 w-full items-center gap-3 rounded-control px-3 text-body hover:bg-surface-muted">
            <LogOut size={20} strokeWidth={1.9} aria-hidden="true" />
            {shell.logOut}
          </button>
        </form>
      </div>
    </>
  );
}

/** The pill search box. Ctrl + K (or ⌘ K) jumps to it. Searching arrives with the product list (T10). */
function SearchBox({ placeholder }: { placeholder: string }) {
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        input.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <form
      role="search"
      onSubmit={(event) => event.preventDefault()}
      className="flex h-11.5 min-w-55 flex-[0_1_580px] items-center gap-3 rounded-full bg-surface px-5 shadow-card focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-green"
    >
      <Search size={22} strokeWidth={1.9} aria-hidden="true" />
      <input
        ref={input}
        type="search"
        aria-label={placeholder}
        placeholder={placeholder}
        className="min-w-0 flex-1 bg-transparent text-body outline-none placeholder:text-text-muted"
      />
    </form>
  );
}

/**
 * Scan (T17): opens the scanner over any page. The camera runs only while the
 * sheet is open; a link on the scan card closes it.
 */
function ScanButton({ label, title, text, lang }: { label: string; title: string; text: ScanPanelText; lang: Lang }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => {
          setOpen(true);
          dialog.current?.showModal();
        }}
        aria-haspopup="dialog"
        aria-label={title}
        className="flex h-11.5 shrink-0 items-center gap-2 rounded-full bg-green px-4 text-body font-semibold text-white shadow-card hover:brightness-95"
      >
        <ScanBarcode size={22} strokeWidth={1.9} aria-hidden="true" />
        <span className="hidden lg:inline">{label}</span>
      </button>
      <dialog
        ref={dialog}
        aria-label={text.scan.dialogTitle}
        onClose={() => setOpen(false)}
        onClick={(event) => {
          // A link on the card goes to another page: close the sheet (and the camera).
          if (event.target === dialog.current || (event.target as Element).closest("a")) dialog.current?.close();
        }}
        className="m-auto max-h-[calc(100dvh-2rem)] w-[min(40rem,calc(100vw-2rem))] overflow-y-auto rounded-card bg-ivory p-5 text-charcoal shadow-sheet backdrop:bg-charcoal/40"
      >
        <div className="mb-4 flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <h2 className="text-heading">{text.scan.dialogTitle}</h2>
            <Link href="/scan" className="mt-0.5 inline-flex items-center gap-1 text-body-sm text-green underline-offset-2 hover:underline">
              {text.scan.openPage}
              <ExternalLink size={14} strokeWidth={1.9} aria-hidden="true" />
            </Link>
          </div>
          <button
            type="button"
            onClick={() => dialog.current?.close()}
            aria-label={text.scan.close}
            className="flex size-11 shrink-0 items-center justify-center rounded-full hover:bg-surface-muted"
          >
            <X size={22} strokeWidth={1.9} aria-hidden="true" />
          </button>
        </div>
        {open && <ScanPanel text={text} lang={lang} />}
      </dialog>
    </>
  );
}

function subscribe(onChange: () => void) {
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  return () => {
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
  };
}

/** The mockup's "All Systems Online", made real: it shows when the phone or laptop loses the internet. */
function OnlineStatus({ online, offline }: { online: string; offline: string }) {
  const isOnline = useSyncExternalStore(subscribe, () => navigator.onLine, () => true);
  return (
    <span role="status" className="hidden items-center gap-2 text-body-sm font-medium lg:flex">
      <span aria-hidden="true" className={`size-2.5 rounded-full ${isOnline ? "bg-green" : "bg-danger"}`} />
      {isOnline ? online : offline}
    </span>
  );
}

/** The bell. There are no notifications yet, so it shows no number. */
export function NotificationsBell({ title, empty, id }: { title: string; empty: string; id: string }) {
  return (
    <>
      <button
        type="button"
        popoverTarget={id}
        aria-label={title}
        className="flex size-10 items-center justify-center rounded-control text-charcoal hover:bg-surface-muted"
      >
        <Bell size={26} strokeWidth={1.9} aria-hidden="true" />
      </button>
      <div
        id={id}
        popover="auto"
        onToggle={openUnderButton}
        className="fixed inset-auto top-16 right-4 m-0 w-72 rounded-card bg-surface p-4 text-charcoal shadow-sheet"
      >
        <p className="text-heading">{title}</p>
        <p className="mt-1 text-body-sm text-text-muted">{empty}</p>
      </div>
    </>
  );
}
