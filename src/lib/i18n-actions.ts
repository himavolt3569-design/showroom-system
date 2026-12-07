"use server";

import { cookies } from "next/headers";
import { LANG_COOKIE, isLang } from "./i18n";

/** Saves the chosen language. Used as a form action, so the page re-renders in one round trip. */
export async function setLanguage(formData: FormData) {
  const lang = formData.get("lang");
  if (!isLang(lang)) return;

  (await cookies()).set(LANG_COOKIE, lang, {
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
    sameSite: "lax",
  });
}
