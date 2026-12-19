import { LogOut, Store } from "lucide-react";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/coming-soon";
import { logout } from "@/lib/auth-actions";
import { getShopUser } from "@/lib/auth";
import { fill, messagesFor } from "@/lib/i18n";
import { getLang } from "@/lib/i18n-server";
import { createClient } from "@/lib/supabase/server";

// A shop login's own app (T57: who you are and Log out; T58 builds Home, Bills,
// Payments and Price list). Only shop logins get here (getShopUser), and every
// read goes through the myshop_* functions as the logged-in person.

export default function ShopPage() {
  return (
    <main className="mx-auto max-w-xl p-4 md:p-8">
      <Suspense fallback={<PageSkeleton />}>
        <ShopHome />
      </Suspense>
    </main>
  );
}

async function ShopHome() {
  const [me, lang] = await Promise.all([getShopUser(), getLang()]);
  const text = messagesFor(lang).shopApp;
  const supabase = await createClient();
  const { data } = await supabase.rpc("myshop_home");
  const shopName = (data as { name?: string } | null)?.name ?? "";

  return (
    <section className="rounded-card bg-surface p-6 shadow-card">
      <h1 className="flex items-center gap-2 text-title">
        <Store size={26} strokeWidth={1.9} aria-hidden="true" className="text-green" />
        {shopName}
      </h1>
      <p className="mt-2 text-body">{fill(text.hello, { name: me.name })}</p>
      <p className="mt-1 text-body-sm text-text-muted">{text.comingText}</p>
      <form action={logout} className="mt-5">
        <button type="submit" className="inline-flex h-12 items-center gap-2 rounded-control border border-divider px-5 text-body font-semibold hover:bg-surface-muted">
          <LogOut size={18} strokeWidth={1.9} aria-hidden="true" />
          {text.logOut}
        </button>
      </form>
    </section>
  );
}
