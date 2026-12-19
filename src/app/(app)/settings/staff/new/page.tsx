import { Suspense } from "react";
import { PageSkeleton } from "@/components/coming-soon";
import { getCurrentUser } from "@/lib/auth";
import { messagesFor } from "@/lib/i18n";
import { getLang } from "@/lib/i18n-server";
import { loadPermissionSetup } from "@/lib/permissions";
import { createStaff } from "../actions";
import { StaffForm } from "../staff-form";
import { BackLink, NoAccess } from "../staff-ui";
import { Title } from "@/components/visual";

export default function NewStaffPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <NewStaffContent />
    </Suspense>
  );
}

async function NewStaffContent() {
  const [me, lang] = await Promise.all([getCurrentUser(), getLang()]);
  const { staff: text } = messagesFor(lang);
  const roles = me.role === "super_admin" ? (await loadPermissionSetup()).roles.filter((r) => !r.isShop) : [];

  return (
    <div className="mx-auto w-full max-w-3xl">
      <BackLink text={text} />
      <div className="mt-2 mb-4">
        <Title path="/settings/staff/new" className="text-title">{text.newTitle}</Title>
        <p className="text-body-sm text-text-muted">{text.newSubtitle}</p>
      </div>
      {me.role === "super_admin" ? <StaffForm mode="new" action={createStaff} roles={roles} text={text} /> : <NoAccess text={text} />}
    </div>
  );
}
