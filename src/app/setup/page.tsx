import { redirect } from "next/navigation";
import { checkSystemInitialized } from "@/app/actions/auth";
import { SetupForm } from "@/components/auth/SetupForm";

export const dynamic = "force-dynamic";

export default async function SetupPage() {
  const initialized = await checkSystemInitialized();
  if (initialized) {
    redirect("/login");
  }

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-slate-100 px-4 py-12">
      <SetupForm />
    </main>
  );
}
