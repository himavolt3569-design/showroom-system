// Name rules for categories, sub-categories and brands (T8), shared by the
// type-or-pick box and the server. No server-only imports, so they can be
// unit-tested. The database tidies and compares names the same way
// (tidy_name() and the lower(name) indexes in supabase/migrations/*_catalog.sql).

export const NAME_MAX = 60;

/** No spaces at the ends, one space between words. */
export function tidyName(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

/** The form used to compare names: tidy and lower case ("  HARPIC " = "harpic"). */
export function nameKey(value: string): string {
  return tidyName(value).toLowerCase();
}

/** A name the database will take, or null. */
export function validName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const name = tidyName(value);
  return name && name.length <= NAME_MAX ? name : null;
}

export type NamedOption = { id: string; name: string };

/**
 * What the type-or-pick box shows for the text typed so far:
 *   - `exact`: the option with this very name, ignoring letter case and spaces
 *     (typing it picks that one, never adds a copy);
 *   - `matches`: options whose name contains the text, those starting with it
 *     first, then A–Z; at most `limit`;
 *   - `canAdd`: the text is a new, valid name.
 */
export function matchOptions<T extends NamedOption>(options: readonly T[], typed: string, limit = 8) {
  const key = nameKey(typed);
  const exact = key ? options.find((o) => nameKey(o.name) === key) : undefined;
  const scored = options
    .map((o) => ({ o, k: nameKey(o.name) }))
    .filter(({ k }) => !key || k.includes(key))
    .sort((a, b) => {
      const sa = key && a.k.startsWith(key) ? 0 : 1;
      const sb = key && b.k.startsWith(key) ? 0 : 1;
      return sa - sb || a.k.localeCompare(b.k);
    })
    .map(({ o }) => o);
  const matches = exact ? [exact, ...scored.filter((o) => o !== exact)] : scored;
  return {
    exact,
    matches: matches.slice(0, limit),
    total: matches.length,
    canAdd: !exact && validName(typed) !== null,
  };
}
