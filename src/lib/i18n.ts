import en from "@/messages/en.json";
import ne from "@/messages/ne.json";

/** The two languages PasalPal speaks. The full translation comes in T21. */
export type Lang = "en" | "ne";
export type Messages = typeof en;

export const LANGS: readonly Lang[] = ["en", "ne"];
export const DEFAULT_LANG: Lang = "en";
export const LANG_COOKIE = "lang";

/** Shown on the language switch, each in its own language. */
export const LANG_NAMES: Record<Lang, string> = { en: "English", ne: "नेपाली" };

const MESSAGES: Record<Lang, Messages> = { en, ne };

export function isLang(value: unknown): value is Lang {
  return value === "en" || value === "ne";
}

export function messagesFor(lang: Lang): Messages {
  return MESSAGES[lang];
}
