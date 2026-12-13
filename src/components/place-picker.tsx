"use client";

import { CalendarDays, ChevronDown, Store, UserRound } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useRef, useState, useTransition } from "react";
import { ConfirmDialog } from "@/app/(app)/inventory/categories/catalog-ui";
import { fill } from "@/lib/i18n";
import { Select } from "./select";

const ICONS = { place: Store, period: CalendarDays, person: UserRound } as const;

/**
 * Which place a page shows (T23): the Main warehouse or the Showroom. Like
 * the mockups' "Main Store" box in the top row. Choosing one opens the page
 * for it (`?place=<id>`), keeping the address's other choices. Since T24 it
 * also picks a period or a salesperson (another `icon`). `big` is the
 * counter's (T30): the place's name, large, so nobody sells from the wrong one.
 */
export function PlacePicker({ places, value, label, icon = "place", big }: {
  /** Each place with the address that shows it (made on the server). */
  places: { id: string; name: string; href: string }[];
  value: string;
  label: string;
  /** A name, not a component: server pages can't send functions to the browser. */
  icon?: keyof typeof ICONS;
  big?: {
    from: string; change: string;
    /** Asked before opening another place (a bill would be lost); `{place}` in the body is its name. */
    ask?: { title: string; body: string; confirm: string; cancel: string };
  };
}) {
  const Icon = ICONS[icon];
  const router = useRouter();
  const id = useId();
  const [pending, start] = useTransition();
  const dialog = useRef<HTMLDialogElement>(null);
  const [asked, setAsked] = useState<(typeof places)[number] | null>(null);
  const go = (place: (typeof places)[number]) => start(() => router.push(place.href));
  const open = (placeId: string) => {
    const place = places.find((p) => p.id === placeId);
    if (!place) return;
    if (!big?.ask) return go(place);
    setAsked(place);
    dialog.current?.showModal();
  };
  const options = places.map((p) => ({ value: p.id, label: p.name }));
  if (big) {
    return (
      <div className="w-full min-w-0 sm:w-auto sm:max-w-full" aria-busy={pending}>
        <label htmlFor={id} className="sr-only">{label}</label>
        <Select
          id={id}
          options={options}
          value={value}
          onChange={open}
          face={
            <span className="flex min-h-16 items-center gap-3 rounded-card border border-green bg-green-tint px-3.5 py-2">
              <span aria-hidden="true" className="flex size-11 shrink-0 items-center justify-center rounded-control bg-green text-white">
                <Icon size={24} strokeWidth={1.9} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-caption text-green">{big.from}</span>
                <span className="block break-words text-heading sm:text-title">{places.find((p) => p.id === value)?.name}</span>
              </span>
              <span aria-hidden="true" className="flex shrink-0 items-center gap-1.5 text-body-sm font-semibold text-green">
                <span className="max-sm:hidden">{big.change}</span>
                <ChevronDown size={18} strokeWidth={2} />
              </span>
            </span>
          }
        />
        {big.ask && (
          <ConfirmDialog
            dialog={dialog}
            title={big.ask.title}
            body={fill(big.ask.body, { place: asked?.name ?? "" })}
            confirm={big.ask.confirm}
            cancel={big.ask.cancel}
            pending={pending}
            onConfirm={() => {
              dialog.current?.close();
              if (asked) go(asked);
            }}
          />
        )}
      </div>
    );
  }
  return (
    <div className="flex w-full items-center gap-2 sm:w-64" aria-busy={pending}>
      <Icon size={20} strokeWidth={1.9} aria-hidden="true" className="shrink-0 text-green" />
      <label htmlFor={id} className="sr-only">{label}</label>
      <Select
        id={id}
        size="sm"
        className="min-w-0 flex-1"
        options={options}
        value={value}
        onChange={open}
      />
    </div>
  );
}
