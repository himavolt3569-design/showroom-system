import { Suspense } from "react";
import { PageSkeleton } from "@/components/coming-soon";
import { getCurrentUser } from "@/lib/auth";
import { messagesFor } from "@/lib/i18n";
import { getLang } from "@/lib/i18n-server";
import { can } from "@/lib/permissions";
import { BackLink } from "../../suppliers/supplier-ui";
import { ShopForm } from "../shop-form";
import { ShopClosed } from "../shop-ui";
import { Title } from "@/components/visual";

// Add a branch (T28).

export default function NewBranchPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <NewBranch />
    </Suspense>
  );
}

async function NewBranch() {
  const [me, lang, allowed] = await Promise.all([getCurrentUser(), getLang(), can("shops.manage")]);
  const messages = messagesFor(lang);
  const text = messages.branches;
  return (
    <>
      <BackLink href="/branches" text={text.back} />
      <Title path="/branches/new" className="mt-1 mb-4 text-title">{text.newTitle}</Title>
      {allowed ? <ShopForm isAdmin={me.role === "super_admin"} lang={lang} text={text} catalogText={messages.catalog} /> : <ShopClosed why={text.noAccess} />}
    </>
  );
}
