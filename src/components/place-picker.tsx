"use client";

import { CalendarDays, Store, UserRound } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useTransition } from "react";
import { Select } from "./select";

const ICONS = { place: Store, period: CalendarDays, person: UserRound } as const;

/**
 * Which place a page shows (T23): the Main warehouse or the Showroom. Like
 * the mockups' "Main Store" box in the top row. Choosing one opens the page
 * for it (`?place=<id>`), keeping the address's other choices. Since T24 it
 * also picks a period or a salesperson (another `icon`).
 */
export function PlacePicker({ places, value, label, icon = "place" }: {
  /** Each place with the address that shows it (made on the server). */
  places: { id: string; name: string; href: string }[];
  value: string;
  label: string;
  /** A name, not a component: server pages can't send functions to the browser. */
  icon?: keyof typeof ICONS;
}) {
  const Icon = ICONS[icon];
  const router = useRouter();
  const id = useId();
  const [pending, start] = useTransition();
  return (
    <div className="flex w-full items-center gap-2 sm:w-64" aria-busy={pending}>
      <Icon size={20} strokeWidth={1.9} aria-hidden="true" className="shrink-0 text-green" />
      <label htmlFor={id} className="sr-only">{label}</label>
      <Select
        id={id}
        size="sm"
        className="flex-1"
        options={places.map((p) => ({ value: p.id, label: p.name }))}
        value={value}
        onChange={(placeId) => {
          const place = places.find((p) => p.id === placeId);
          if (place) start(() => router.push(place.href));
        }}
      />
    </div>
  );
}
