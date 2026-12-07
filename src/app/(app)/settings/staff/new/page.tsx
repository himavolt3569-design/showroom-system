import { Suspense } from "react";
import { PageSkeleton } from "@/components/coming-soon";
import { getCurrentUser } from "@/lib/auth";
import { messagesFor } from "@/lib/i18n";
import { getLang } from "@/lib/i18n-server";
import { createStaff } from "../actions";
import { StaffForm } from "../staff-form";
import { BackLink, NoAccess } from "../staff-ui";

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

  return (
    <div className="mx-auto w-full max-w-3xl">
      <BackLink text={text} />
      <div className="mt-2 mb-4">
        <h1 className="text-title">{text.newTitle}</h1>
        <p className="text-body-sm text-text-muted">{text.newSubtitle}</p>
      </div>
      {me.role === "super_admin" ? <StaffForm mode="new" action={createStaff} text={text} /> : <NoAccess text={text} />}
    </div>
  );
}
