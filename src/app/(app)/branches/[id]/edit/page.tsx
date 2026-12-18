import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/coming-soon";
import { getCurrentUser } from "@/lib/auth";
import { fill, messagesFor } from "@/lib/i18n";
import { getLang } from "@/lib/i18n-server";
import { can } from "@/lib/permissions";
import { loadShop } from "@/lib/shops";
import { isUuid } from "@/lib/staff";
import { BackLink } from "../../../suppliers/supplier-ui";
import { ShopForm } from "../../shop-form";
import { ShopClosed } from "../../shop-ui";
import { Title } from "@/components/visual";

// Change a branch (T28). An own showroom is only Super Admin's to change.

type Props = PageProps<"/branches/[id]/edit">;

export default function EditBranchPage({ params, searchParams }: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <EditBranch params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function EditBranch({ params, searchParams }: Pick<Props, "params" | "searchParams">) {
  const [{ id }, { photo }, me, lang, allowed] = await Promise.all([params, searchParams, getCurrentUser(), getLang(), can("shops.manage")]);
  const messages = messagesFor(lang);
  const text = messages.branches;
  const isAdmin = me.role === "super_admin";

  const shop = allowed && isUuid(id) ? await loadShop(id) : null;
  if (allowed && !shop) notFound();
  const mayEdit = shop && (shop.kind === "external" || isAdmin);

  return (
    <>
      {shop ? <BackLink href={`/branches/${shop.id}`} text={fill(text.backTo, { name: shop.name })} /> : <BackLink href="/branches" text={text.back} />}
      <Title path="/branches/edit" className="mt-1 mb-4 text-title">{text.editTitle}</Title>
      {mayEdit ? (
        <ShopForm key={shop.id} shop={shop} isAdmin={isAdmin} photoFailed={photo === "failed"} lang={lang} text={text} catalogText={messages.catalog} />
      ) : (
        <ShopClosed why={allowed ? text.adminOnly : text.noAccess} />
      )}
    </>
  );
}
