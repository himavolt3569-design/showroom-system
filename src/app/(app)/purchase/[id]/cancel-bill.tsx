"use client";

import { X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import type { Messages } from "@/lib/i18n";
import { dangerButton } from "../../settings/staff/staff-ui";
import { cancelBill } from "../actions";
import { ReasonDialog } from "../reason-dialog";

/** "Cancel this bill": asks why, then takes its stock back out (refused if the stock is gone). */
export function CancelBill({ id, text }: { id: string; text: Messages["purchase"] }) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startCancelling] = useTransition();

  return (
    <section aria-labelledby="cancel-bill" className="mt-4 rounded-card bg-surface p-4 shadow-card md:p-5">
      <h2 id="cancel-bill" className="text-heading">{text.cancelTitle}</h2>
      <p className="mt-1 text-body-sm text-text-muted">{text.cancelText}</p>
      <button
        type="button"
        onClick={() => {
          setError(null);
          dialog.current?.showModal();
        }}
        className={`${dangerButton} mt-3`}
      >
        <X size={18} strokeWidth={2} aria-hidden="true" />
        {text.cancelBill}
      </button>
      <ReasonDialog
        dialog={dialog}
        title={text.cancelTitle}
        body={text.cancelText}
        label={text.reason}
        confirm={pending ? text.cancelling : text.cancelBill}
        keep={text.keep}
        pending={pending}
        error={error}
        onConfirm={(reason) =>
          startCancelling(async () => {
            const result = await cancelBill(id, reason);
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
