"use client";

import { CircleAlert, CircleCheck, RotateCcw } from "lucide-react";
import { useState, useTransition } from "react";
import { fill, type Messages } from "@/lib/i18n";
import { secondaryButton } from "../staff/staff-ui";
import { restoreItem } from "./actions";

/** Brings a deleted item back. Restoring can be undone by deleting again, so no "are you sure?". */
export function RestoreButton({ table, id, label, text }: { table: string; id: string; label: string; text: Messages["records"] }) {
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<{ good: boolean; text: string } | null>(null);

  function restore() {
    setMessage(null);
    startTransition(async () => {
      const result = await restoreItem(table, id);
      setMessage(
        result.ok
          ? { good: true, text: fill(text.restored, { name: label }) }
          : { good: false, text: result.reason === "nameTaken" ? text.nameTaken : result.reason === "parentDeleted" ? text.parentDeleted : text.failed },
      );
    });
  }

  return (
    <span className="flex flex-col items-end gap-1 max-sm:w-full max-sm:items-stretch">
      <button type="button" onClick={restore} disabled={pending} className={secondaryButton}>
        <RotateCcw size={18} strokeWidth={1.9} aria-hidden="true" />
        {pending ? text.restoring : text.restore}
      </button>
      {message && (
        <span role={message.good ? "status" : "alert"} className={`flex max-w-xs gap-1.5 text-caption ${message.good ? "text-good" : "text-danger"}`}>
          {message.good ? (
            <CircleCheck size={14} strokeWidth={2} aria-hidden="true" className="mt-0.5 shrink-0" />
          ) : (
            <CircleAlert size={14} strokeWidth={2} aria-hidden="true" className="mt-0.5 shrink-0" />
          )}
          {message.text}
        </span>
      )}
    </span>
  );
}
