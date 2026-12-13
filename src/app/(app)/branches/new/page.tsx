import { Suspense } from "react";
import { PageSkeleton } from "@/components/coming-soon";
import { getCurrentUser } from "@/lib/auth";
import { messagesFor } from "@/lib/i18n";
import { getLang } from "@/lib/i18n-server";
import { canSeeShops } from "@/lib/shops";
import { BackLink } from "../../suppliers/supplier-ui";
import { ShopForm } from "../shop-form";
import { ShopClosed } from "../shop-ui";

// Add a branch (T28).

export default function NewBranchPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <NewBranch />
    </Suspense>
  );
}

async function NewBranch() {
  const [me, lang, allowed] = await Promise.all([getCurrentUser(), getLang(), canSeeShops()]);
  const messages = messagesFor(lang);
  const text = messages.branches;
  return (
    <>
      <BackLink href="/branches" text={text.back} />
      <h1 className="mt-1 mb-4 text-title">{text.newTitle}</h1>
      {allowed ? <ShopForm isAdmin={me.role === "super_admin"} lang={lang} text={text} catalogText={messages.catalog} /> : <ShopClosed why={text.noAccess} />}
    </>
  );
}
