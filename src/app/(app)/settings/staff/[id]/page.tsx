import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/coming-soon";
import { getCurrentUser } from "@/lib/auth";
import { messagesFor } from "@/lib/i18n";
import { getLang } from "@/lib/i18n-server";
import { adToBs, formatBs, nepalDate } from "@/lib/nepali-date";
import { getStaff } from "@/lib/staff";
import { updateStaff } from "../actions";
import { LoginCard } from "../login-card";
import { StaffForm } from "../staff-form";
import { BackLink, NoAccess, RoleLabel, StatusBadge } from "../staff-ui";

// One staff member: their details on the left, their login on the right.

export default function StaffMemberPage({ params }: PageProps<"/settings/staff/[id]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <StaffMemberContent params={params} />
    </Suspense>
  );
}

async function StaffMemberContent({ params }: Pick<PageProps<"/settings/staff/[id]">, "params">) {
  const [{ id }, me, lang] = await Promise.all([params, getCurrentUser(), getLang()]);
  const { staff: text } = messagesFor(lang);

  if (me.role !== "super_admin") {
    return (
      <>
        <BackLink text={text} />
        <NoAccess text={text} />
      </>
    );
  }

  const member = await getStaff(id);
  if (!member) notFound();

  const offDate = member.switchedOffAt ? formatBs(adToBs(nepalDate(new Date(member.switchedOffAt))), lang) : null;

  return (
    <>
      <BackLink text={text} />
      <div className="mt-2 mb-4">
        <h1 className="text-title">{member.fullName}</h1>
        <p className="mt-1 flex flex-wrap items-center gap-3 text-body-sm">
          <RoleLabel member={member} text={text} />
          <StatusBadge member={member} text={text} />
        </p>
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <StaffForm
          mode="edit"
          action={updateStaff.bind(null, member.id)}
          values={{ fullName: member.fullName, email: member.email, phone: member.phone }}
          photoUrl={member.photoUrl}
          text={text}
        />
        <LoginCard member={member} isMe={member.id === me.id} offDate={offDate} text={text} />
      </div>
    </>
  );
}
