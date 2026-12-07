"use client";

import { Bell, ChevronDown, Search } from "lucide-react";
import { useEffect, useRef, useSyncExternalStore } from "react";
import type { Lang, Messages } from "@/lib/i18n";
import { LanguageSwitch } from "./language-switch";
import { Avatar, type ShellUser } from "./user";

type Props = { shell: Messages["shell"]; lang: Lang; user: ShellUser };

/** The laptop and tablet top bar from the Dashboard mockup. */
export function TopBar({ shell, lang, user }: Props) {
  return (
    <header className="hidden min-h-12.5 items-center gap-5 px-5 pt-3 md:flex lg:pr-4.5">
      <SearchBox placeholder={shell.search} />
      <div className="ml-auto flex shrink-0 items-center gap-4 whitespace-nowrap lg:gap-6.5">
        <OnlineStatus online={shell.online} offline={shell.offline} />
        <NotificationsBell title={shell.notifications} empty={shell.noNotifications} id="notifications" />
        <LanguageSwitch lang={lang} title={shell.language} size="full" id="language" />
        <div className="flex items-center gap-2.5">
          <Avatar user={user} className="size-11.5 bg-green text-white" />
          <div className="hidden xl:block">
            <p className="text-body font-semibold">{user.name}</p>
            <p className="text-caption font-normal text-text-muted">{user.role}</p>
          </div>
          <ChevronDown size={18} strokeWidth={1.9} aria-hidden="true" className="hidden xl:block" />
        </div>
      </div>
    </header>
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
        className="fixed inset-auto top-16 right-4 m-0 w-72 rounded-card bg-surface p-4 text-charcoal shadow-sheet"
      >
        <p className="text-heading">{title}</p>
        <p className="mt-1 text-body-sm text-text-muted">{empty}</p>
      </div>
    </>
  );
}
