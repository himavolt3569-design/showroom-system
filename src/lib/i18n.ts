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

/** The language a value asks for (e.g. ?lang=ne in an address), or English. */
export function langOf(value: unknown): Lang {
  return isLang(value) ? value : DEFAULT_LANG;
}

export function messagesFor(lang: Lang): Messages {
  return MESSAGES[lang];
}

/** Fills {name}-style blanks in a label: fill("Hi {name}!", { name: "Ram" }). */
export function fill(text: string, values: Record<string, string | number>): string {
  return text.replace(/\{(\w+)\}/g, (blank, key: string) => (key in values ? String(values[key]) : blank));
}
