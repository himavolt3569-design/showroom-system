"use client";

import { X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { fill, type Messages } from "@/lib/i18n";
import { ReasonDialog } from "../../purchase/reason-dialog";
import { dangerButton } from "../../settings/staff/staff-ui";
import { cancelSale } from "../actions";

/** "Cancel sale": asks why, then puts every item back into stock at once. */
export function CancelSale({ id, place, text }: { id: string; place: string; text: Messages["sales"] }) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startCancelling] = useTransition();
  const body = fill(text.cancelText, { place });

  return (
    <section aria-labelledby="cancel-sale" className="mt-4 rounded-card bg-surface p-4 shadow-card md:p-5">
      <h2 id="cancel-sale" className="text-heading">{text.cancelTitle}</h2>
      <p className="mt-1 text-body-sm text-text-muted">{body}</p>
      <button
        type="button"
        onClick={() => {
          setError(null);
          dialog.current?.showModal();
        }}
        className={`${dangerButton} mt-3`}
      >
        <X size={18} strokeWidth={2} aria-hidden="true" />
        {text.cancelSale}
      </button>
      <ReasonDialog
        dialog={dialog}
        title={text.cancelTitle}
        body={body}
        label={text.reason}
        confirm={pending ? text.cancelling : text.cancelSale}
        keep={text.keep}
        pending={pending}
        error={error}
        onConfirm={(reason) =>
          startCancelling(async () => {
            const result = await cancelSale(id, reason);
            if (result.ok) {
              dialog.current?.close();
              router.refresh();
            } else setError(text.cancelFails[result.reason]);
          })
        }
      />
    </section>
  );
}
