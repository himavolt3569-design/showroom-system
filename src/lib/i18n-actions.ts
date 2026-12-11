"use server";

import { getCurrentUser } from "./auth";
import { isCal } from "./dates";
import { isLang } from "./i18n";
import { setDisplayCookies } from "./i18n-server";
import { createClient } from "./supabase/server";

/**
 * Saves the chosen language and/or calendar (form fields `lang`, `cal`) on the
 * person's profile, then in the cookies the pages read. Used as a form action,
 * so the page re-renders in one round trip. Unknown values are ignored.
 */
export async function setDisplay(formData: FormData): Promise<void> {
  const lang = formData.get("lang");
  const cal = formData.get("cal");
  const display = { lang: isLang(lang) ? lang : undefined, cal: isCal(cal) ? cal : undefined };
  if (!display.lang && !display.cal) return;

  // Their own client, never the admin one: set_my_display() changes only the
  // caller's own row, and the change log records who did it.
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (data?.claims) {
    const { error } = await supabase.rpc("set_my_display", {
      p_lang: display.lang ?? null,
      p_calendar: display.cal ?? null,
    });
    if (error) throw new Error(`Couldn't save the display choice: ${error.message}`);
  }

  await setDisplayCookies(display);
}

/** Copies the person's language and calendar from their profile into the cookies (see DisplaySync). */
export async function syncDisplay(): Promise<void> {
  const { lang, cal } = await getCurrentUser();
  await setDisplayCookies({ lang, cal });
}
