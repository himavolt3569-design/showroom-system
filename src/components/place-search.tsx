"use client";

import { MapPin, Search } from "lucide-react";
import { useState, useTransition } from "react";
import { secondaryButton } from "@/app/(app)/settings/staff/staff-ui";
import type { Lang, Messages } from "@/lib/i18n";
import { searchPlaces, type FoundPlace } from "@/lib/place-search";
import type { Spot } from "@/lib/validation/shop";

/** The search box above the branch form's map (T29): find a place by name, pick one, and the pin goes there. */
export function PlaceSearch({ onPick, lang, text }: { onPick: (spot: Spot) => void; lang: Lang; text: Messages["branches"] }) {
  const [words, setWords] = useState("");
  const [found, setFound] = useState<FoundPlace[] | "failed" | null>(null);
  const [finding, startFinding] = useTransition();

  const find = () => {
    if (!words.trim() || finding) return;
    startFinding(async () => setFound(await searchPlaces(words.trim(), lang).catch(() => "failed" as const)));
  };

  return (
    <div role="search">
      <div className="flex gap-2">
        <input
          type="search" aria-label={text.findPlace} placeholder={text.findPlaceHint} autoComplete="off" maxLength={100}
          value={words} onChange={(event) => setWords(event.target.value)}
          onKeyDown={(event) => {
            // It sits inside the branch form: Enter must search, not save the branch.
            if (event.key !== "Enter") return;
            event.preventDefault();
            find();
          }}
          className="h-12 min-w-0 flex-1 rounded-control border border-input-border bg-surface px-4 text-body text-charcoal md:h-11"
        />
        <button type="button" onClick={find} disabled={finding} className={`${secondaryButton} shrink-0 whitespace-nowrap md:h-11`}>
          <Search size={18} strokeWidth={1.9} aria-hidden="true" />
          {finding ? text.finding : text.find}
        </button>
      </div>
      {found === "failed" || found?.length === 0 ? (
        <p role="status" className="mt-2 text-body-sm text-danger">{found === "failed" ? text.findFailed : text.noPlaces}</p>
      ) : found && (
        <ul className="mt-2 max-h-60 overflow-y-auto rounded-control border border-divider">
          {found.map((place, i) => (
            <li key={i} className="border-b border-divider last:border-b-0">
              <button
                type="button"
                onClick={() => {
                  onPick(place.spot);
                  setFound(null);
                }}
                className="flex min-h-12 w-full items-center gap-2.5 px-3 py-2 text-left text-body-sm hover:bg-green-tint"
              >
                <MapPin size={18} strokeWidth={1.9} aria-hidden="true" className="shrink-0 text-green" />
                <span className="min-w-0">
                  <span className="block font-medium">{place.name}</span>
                  {place.area && <span className="block text-caption text-text-muted">{place.area}</span>}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
