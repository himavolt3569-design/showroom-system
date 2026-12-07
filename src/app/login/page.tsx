import { redirect } from "next/navigation";
import { checkSystemInitialized } from "@/app/actions/auth";
import { LoginForm } from "@/components/auth/LoginForm";
import { getCurrentErpSession } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

interface LoginPageProps {
  searchParams: Promise<{
    next?: string;
    setup?: string;
    registered?: string;
    session?: string;
  }>;
}

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const session = await getCurrentErpSession();
  if (session) {
    redirect("/dashboard");
  }

  const [initialized, params] = await Promise.all([
    checkSystemInitialized(),
    searchParams,
  ]);

  return (
    <main className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden bg-slate-50 px-4 py-12">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(#cbd5e1_1px,transparent_1px)] [background-size:20px_20px] opacity-55"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-40 left-1/2 h-96 w-[44rem] -translate-x-1/2 rounded-full bg-emerald-500/10 blur-3xl"
      />
      <div className="relative z-10 flex w-full justify-center">
        <LoginForm
          initialized={initialized}
          nextPath={params.next}
          setupComplete={params.setup === "complete"}
          registered={params.registered === "1"}
          sessionInvalid={params.session === "invalid"}
        />
      </div>
    </main>
  );
}
