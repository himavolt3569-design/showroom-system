"use client";

import { Suspense, use, type ReactNode } from "react";
import { canSeeLink, type NavLink } from "./nav";

/**
 * Shows a menu link only to people allowed to use its page (T8). The person's
 * permissions are still on their way, so only gated links wait; the rest of the
 * menu shows at once (same idea as the user promise in app-shell.tsx).
 */
export function Gate({ link, allowed, children }: { link: NavLink; allowed: Promise<string[]>; children: ReactNode }) {
  if (!link.permissions) return children;
  return (
    <Suspense fallback={null}>
      <Allowed link={link} allowed={allowed}>{children}</Allowed>
    </Suspense>
  );
}

function Allowed({ link, allowed, children }: { link: NavLink; allowed: Promise<string[]>; children: ReactNode }) {
  return canSeeLink(link, use(allowed)) ? children : null;
}
