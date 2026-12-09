"use client";

import { Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { fill, type Messages } from "@/lib/i18n";
import { ConfirmDialog, Note } from "../../categories/catalog-ui";
import { dangerButton } from "../../../settings/staff/staff-ui";
import { deleteProduct } from "../actions";

/** "Delete product": asks first, then moves it to Deleted items and goes back to the list. */
export function DeleteProduct({ id, name, text, catalogText }: { id: string; name: string; text: Messages["products"]; catalogText: Messages["catalog"] }) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [pending, startTransition] = useTransition();
  const [note, setNote] = useState<{ good: boolean; text: string } | null>(null);

  return (
    <section className="mt-6 border-t border-divider pt-5">
      <button type="button" onClick={() => dialog.current?.showModal()} className={dangerButton}>
        <Trash2 size={18} strokeWidth={1.9} aria-hidden="true" />
        {text.delete}
      </button>
      <Note note={note} />
      <ConfirmDialog
        dialog={dialog}
        title={fill(text.deleteTitle, { name })}
        body={text.deleteText}
        confirm={catalogText.delete}
        cancel={text.cancel}
        pending={pending}
        onConfirm={() =>
          startTransition(async () => {
            const result = await deleteProduct(id);
            dialog.current?.close();
            if (result.ok) router.push("/inventory/products");
            else setNote({ good: false, text: result.reason === "hasStock" ? text.deleteHasStock : text.reasons[result.reason] });
          })
        }
      />
    </section>
  );
}
