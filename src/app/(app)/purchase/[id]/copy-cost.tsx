"use client";

import { Copy } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { formatRs } from "@/lib/format";
import type { Messages } from "@/lib/i18n";
import { copyCost } from "../actions";

/**
 * Prem Sir only (T11): his own cost for the size beside the bill's cost, and
 * "Use as my cost" when they differ (developer, 2026-12-09).
 */
export function CopyCost({ variantId, billCost, ownCost, text }: {
  variantId: string; billCost: number; ownCost: number | null; text: Messages["purchase"];
}) {
  const router = useRouter();
  const [pending, startCopying] = useTransition();
  const [note, setNote] = useState<{ good: boolean; text: string } | null>(null);
  const same = ownCost === billCost;

  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-caption">
      <span className="whitespace-nowrap">{ownCost === null ? text.noCost : formatRs(ownCost / 100)}</span>
      {same ? (
        <span className="text-good">{text.sameCost}</span>
      ) : (
        <button
          type="button"
          disabled={pending}
          onClick={() =>
            startCopying(async () => {
              const result = await copyCost(variantId, billCost);
              setNote(result.ok ? { good: true, text: text.copiedCost } : { good: false, text: text.copyFailed });
              if (result.ok) router.refresh();
            })
          }
          className="inline-flex h-11 items-center gap-1 rounded-control px-2 font-semibold text-green hover:bg-green-tint disabled:opacity-60 md:h-8"
        >
          <Copy size={14} strokeWidth={2} aria-hidden="true" />
          {pending ? text.copyingCost : text.copyCost}
        </button>
      )}
      {note && <span role={note.good ? "status" : "alert"} className={note.good ? "text-good" : "text-danger"}>{note.text}</span>}
    </span>
  );
}
