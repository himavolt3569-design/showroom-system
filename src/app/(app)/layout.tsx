import { Suspense, type ReactNode } from "react";
import { AppShell, AppShellFallback } from "@/components/shell/app-shell";

// Every page inside (app) gets the PasalPal shell. The shell reads the language
// cookie, so it waits for the request inside <Suspense> (Cache Components rule).
export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<AppShellFallback />}>
      <AppShell>{children}</AppShell>
    </Suspense>
  );
}
