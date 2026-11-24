import { AppShell } from "@/components/layout/AppShell";
import { requireErpSession } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export default async function ErpProtectedLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await requireErpSession();

  return (
    <AppShell
      userId={session.user.id}
      fullName={session.profile.full_name}
      email={session.profile.email}
      role={session.role}
      organization={session.organization}
      province={session.province}
    >
      {children}
    </AppShell>
  );
}
