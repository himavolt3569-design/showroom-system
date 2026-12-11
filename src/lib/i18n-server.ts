import "server-only";
import { cookies } from "next/headers";
import { CAL_COOKIE, DEFAULT_CAL, isCal, type Dates } from "./dates";
import { DEFAULT_LANG, LANG_COOKIE, isLang, type Lang } from "./i18n";

/**
 * The language this person picked, from the cookie. The profile is the record
 * (T21); the cookie is its copy, so a page never waits on the database for it.
 */
export async function getLang(): Promise<Lang> {
  const value = (await cookies()).get(LANG_COOKIE)?.value;
  return isLang(value) ? value : DEFAULT_LANG;
}

/** The language and calendar (BS or AD) this person picked, from the cookies. English and BS by default. */
export async function getDates(): Promise<Dates> {
  const jar = await cookies();
  const lang = jar.get(LANG_COOKIE)?.value;
  const cal = jar.get(CAL_COOKIE)?.value;
  return { lang: isLang(lang) ? lang : DEFAULT_LANG, cal: isCal(cal) ? cal : DEFAULT_CAL };
}

const YEAR = 60 * 60 * 24 * 365;

/**
 * Writes the language and/or calendar cookies. Only in a Server Action or
 * Route Handler: a page can't set cookies while it renders.
 */
export async function setDisplayCookies(display: Partial<Dates>): Promise<void> {
  const jar = await cookies();
  const options = { path: "/", maxAge: YEAR, sameSite: "lax" } as const;
  if (display.lang) jar.set(LANG_COOKIE, display.lang, options);
  if (display.cal) jar.set(CAL_COOKIE, display.cal, options);
}
