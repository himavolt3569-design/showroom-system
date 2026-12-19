import { KeyRound, LogOut } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { LanguageSwitch } from "@/components/shell/language-switch";
import { logout } from "@/lib/auth-actions";
import { messagesFor } from "@/lib/i18n";
import { getDates } from "@/lib/i18n-server";
import { loadMyShopHome, myShopSwitches } from "@/lib/my-shop";
import { ShopTabs } from "./shop-tabs";

// A shop login's own small app (T58, design "What a shop owner gets"): logo,
// the shop's name, four tabs (Home, Bills, Payments, Price list), language and
// calendar, password and Log out. No bell, no search, no side menu. Each page
// starts with getShopUser() (through the my-shop loaders), which sends anyone
// who isn't a live shop login away.

export default function ShopLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<div className="h-28 bg-green" aria-busy="true" />}>
      <ShopShell>{children}</ShopShell>
    </Suspense>
  );
}

async function ShopShell({ children }: { children: ReactNode }) {
  const { lang, cal } = await getDates();
  const { shopApp: text, shell } = messagesFor(lang);
  const [home, on] = await Promise.all([loadMyShopHome(), myShopSwitches()]);
  const tabs = [
    { href: "/shop", label: text.tabs.home, icon: "home" as const },
    ...(on.bills ? [{ href: "/shop/bills", label: text.tabs.bills, icon: "bills" as const }] : []),
    ...(on.payments ? [{ href: "/shop/payments", label: text.tabs.payments, icon: "payments" as const }] : []),
    ...(on.priceList ? [{ href: "/shop/price-list", label: text.tabs.priceList, icon: "prices" as const }] : []),
  ];

  return (
    <div lang={lang} className="min-h-dvh">
      <header className="bg-green text-white [&_:focus-visible]:outline-white">
        <div className="mx-auto flex max-w-3xl items-center gap-3 px-4 py-3">
          <Link href="/shop" className="shrink-0" aria-label="PasalPal">
            <Image src="/brand/app-icon.webp" alt="" width={40} height={35} priority className="h-auto w-9" />
          </Link>
          <div className="min-w-0">
            <p className="text-[22px] leading-tight font-bold tracking-tight" aria-hidden="true">
              <span className="text-white">pasal</span><span className="text-tangerine">pal</span>
            </p>
            <h1 className="truncate text-body-sm font-medium text-on-green-muted">{home?.name}</h1>
          </div>
          <div className="ml-auto flex shrink-0 items-center gap-1 rounded-control bg-white text-charcoal">
            <LanguageSwitch lang={lang} cal={cal} text={shell} size="compact" id="shop-language" />
          </div>
          <Link href="/account/password" aria-label={text.password} title={text.password}
            className="flex size-10 shrink-0 items-center justify-center rounded-control hover:bg-white/10">
            <KeyRound size={20} strokeWidth={1.9} aria-hidden="true" />
          </Link>
          <form action={logout}>
            <button type="submit" aria-label={text.logOut} title={text.logOut}
              className="flex size-10 items-center justify-center rounded-control hover:bg-white/10">
              <LogOut size={20} strokeWidth={1.9} aria-hidden="true" />
            </button>
          </form>
        </div>
        <ShopTabs tabs={tabs} label={text.tabsLabel} />
      </header>
      <main id="content" className="mx-auto max-w-3xl px-4 pt-4 pb-12">{children}</main>
    </div>
  );
}
