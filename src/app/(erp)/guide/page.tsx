import {
  ClientGuideContent,
  ClientGuidePrintHeader,
} from "@/components/guide/ClientGuideCenter";
import { requireErpSession } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export default async function GuidePage() {
  const session = await requireErpSession();

  return (
    <div className="space-y-4">
      <ClientGuidePrintHeader />
      <ClientGuideContent
        role={session.role}
        fullName={session.profile.full_name}
      />
    </div>
  );
}
