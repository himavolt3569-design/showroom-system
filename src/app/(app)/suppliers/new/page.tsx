import { Suspense } from "react";
import { PageSkeleton } from "@/components/coming-soon";
import { getCurrentUser } from "@/lib/auth";
import { messagesFor } from "@/lib/i18n";
import { getLang } from "@/lib/i18n-server";
import { can } from "@/lib/permissions";
import { purchasesOn } from "@/lib/purchases";
import { createSupplier } from "../actions";
import { SupplierForm } from "../supplier-form";
import { BackLink, PurchaseClosed } from "../supplier-ui";
import { Title } from "@/components/visual";

// Add a supplier (T15).

export default function NewSupplierPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <NewSupplier />
    </Suspense>
  );
}

async function NewSupplier() {
  const [me, lang, on, allowed] = await Promise.all([getCurrentUser(), getLang(), purchasesOn(), can("purchase.manage")]);
  const text = messagesFor(lang).suppliers;
  return (
    <>
      <BackLink href="/suppliers" text={text.back} />
      <Title path="/suppliers/new" className="mt-1 mb-4 text-title">{text.newTitle}</Title>
      {on && allowed ? (
        <SupplierForm mode="new" action={createSupplier} text={text} />
      ) : (
        <PurchaseClosed why={on ? "noAccess" : "off"} isAdmin={me.role === "super_admin"} text={text} />
      )}
    </>
  );
}
