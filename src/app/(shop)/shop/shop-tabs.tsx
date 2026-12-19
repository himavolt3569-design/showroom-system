"use client";

import { House, ReceiptText, Tags, Wallet } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

const ICONS = { home: House, bills: ReceiptText, payments: Wallet, prices: Tags } as const;

/** The shop app's tabs under its green bar: the open one is a white tab. */
export function ShopTabs({ tabs, label }: { tabs: { href: string; label: string; icon: keyof typeof ICONS }[]; label: string }) {
  const path = usePathname();
  const on = (href: string) => (href === "/shop" ? path === "/shop" : path.startsWith(href));
  return (
    <nav aria-label={label} className="mx-auto flex max-w-3xl gap-1 px-2">
      {tabs.map((t) => {
        const Icon = ICONS[t.icon];
        const active = on(t.href);
        return (
          <Link key={t.href} href={t.href} aria-current={active ? "page" : undefined}
            className={`flex min-w-0 flex-1 flex-col items-center gap-0.5 rounded-t-control px-1 pt-2 pb-2 text-caption font-medium sm:flex-row sm:justify-center sm:gap-2 sm:text-body-sm ${
              active ? "bg-ivory text-green" : "text-on-green-muted hover:bg-white/10 hover:text-white"}`}>
            <Icon size={20} strokeWidth={1.9} aria-hidden="true" className="shrink-0" />
            <span className="truncate">{t.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
