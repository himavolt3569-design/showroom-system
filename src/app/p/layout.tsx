import type { Metadata } from "next";
import type { ReactNode } from "react";

// Pages anyone with the link may open, logged in or not (T19: the shared
// price list). No menu and no login: the root layout gives the fonts and
// globals.css, and the proxy lets /p/price-list/ through untouched
// (isOpenPath). Never shown in search results.

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default function OpenLayout({ children }: { children: ReactNode }) {
  return <main className="mx-auto max-w-[1280px] px-4 pt-3 pb-10 md:px-5 md:pt-4">{children}</main>;
}
