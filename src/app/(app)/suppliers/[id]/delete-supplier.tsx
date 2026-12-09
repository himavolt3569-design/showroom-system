"use client";

import { Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { fill, type Messages } from "@/lib/i18n";
import { ConfirmDialog, Note } from "../../inventory/categories/catalog-ui";
import { dangerButton } from "../../settings/staff/staff-ui";
import { deleteSupplier } from "../actions";

/** "Delete supplier": asks first, then moves it to Deleted items. Refused while money is still to settle. */
export function DeleteSupplier({ id, name, text, cancel }: { id: string; name: string; text: Messages["suppliers"]; cancel: string }) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [pending, startTransition] = useTransition();
  const [note, setNote] = useState<{ good: boolean; text: string } | null>(null);

  return (
    <section aria-labelledby="delete-supplier" className="mt-4 rounded-card bg-surface p-4 shadow-card md:p-5">
      <h2 id="delete-supplier" className="text-heading">{text.deleteTitle}</h2>
      <p className="mt-1 text-body-sm text-text-muted">{text.deleteText}</p>
      <button type="button" onClick={() => dialog.current?.showModal()} className={`${dangerButton} mt-3`}>
        <Trash2 size={18} strokeWidth={1.9} aria-hidden="true" />
        {text.delete}
      </button>
      <Note note={note} />
      <ConfirmDialog
        dialog={dialog}
        title={fill(text.deleteConfirm, { name })}
        body={text.deleteText}
        confirm={text.delete}
        cancel={cancel}
        pending={pending}
        onConfirm={() =>
          startTransition(async () => {
            const result = await deleteSupplier(id);
            dialog.current?.close();
            if (result.ok) router.push("/suppliers");
            else setNote({ good: false, text: text.fails[result.reason === "nameTaken" ? "failed" : result.reason] });
          })
        }
      />
    </section>
  );
}
