"use client";

import { ChevronDown } from "lucide-react";
import { useState, type ReactNode } from "react";

/** The optional boxes, folded away (client, 2026-12-12: "too many boxes"). Opens by itself when one of them has a mistake. */
export function More({ label, open, children }: { label: string; open: boolean; children: ReactNode }) {
  const [shown, setShown] = useState(false);
  return (
    <details open={shown || open} onToggle={(e) => setShown(e.currentTarget.open)} className="group mt-4">
      <summary className="-ml-2 inline-flex min-h-11 cursor-pointer list-none items-center gap-1.5 rounded-control px-2 text-body-sm font-semibold text-green hover:bg-green-tint [&::-webkit-details-marker]:hidden">
        <ChevronDown size={17} strokeWidth={2} aria-hidden="true" className="shrink-0 transition-transform duration-150 group-open:rotate-180" />
        {label}
      </summary>
      <div className="mt-2">{children}</div>
    </details>
  );
}
