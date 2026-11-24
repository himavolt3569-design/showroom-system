import { redirect } from "next/navigation";
import { getCurrentErpSession } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const session = await getCurrentErpSession();
  if (session) {
    redirect("/dashboard");
  }
  redirect("/login");
}
