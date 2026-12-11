"use client";

import { useRouter } from "next/navigation";
import { use, useEffect, useRef } from "react";
import type { Dates } from "@/lib/dates";
import { needsSync } from "@/lib/display-rules";
import { syncDisplay } from "@/lib/i18n-actions";

type Props = { profile: Promise<Dates>; cookie: Dates };

/**
 * Keeps the language and calendar cookies in step with the profile (T21). The
 * page is drawn from the cookies, so it never waits on the database; once the
 * profile streams in, a mismatch (a choice made on another phone, or new
 * cookies) is copied into the cookies and the page is drawn again. Renders
 * nothing. Render it inside its own <Suspense>.
 */
export function DisplaySync({ profile, cookie }: Props) {
  const { lang, cal } = use(profile);
  const router = useRouter();
  // One try per mismatch: if the cookies can't be written, don't loop.
  const tried = useRef("");

  const { lang: cookieLang, cal: cookieCal } = cookie;

  useEffect(() => {
    if (!needsSync({ lang, cal }, { lang: cookieLang, cal: cookieCal })) return;
    const key = `${lang}/${cal} ${cookieLang}/${cookieCal}`;
    if (tried.current === key) return;
    tried.current = key;
    syncDisplay().then(() => router.refresh(), (problem: unknown) => console.error("display sync:", problem));
  }, [lang, cal, cookieLang, cookieCal, router]);

  return null;
}
