"use client";

import { Check, Undo2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { fill, type Messages } from "@/lib/i18n";
import { ReasonDialog } from "../../../purchase/reason-dialog";
import { dangerButton, primaryButton, secondaryButton } from "../../../settings/staff/staff-ui";
import { decideWriteOff, withdrawWriteOff } from "../actions";

// Approve / Refuse (an approver, never on their own) and Withdraw (the person
// who asked), while a write-off waits (T14).

type Text = Messages["writeOffs"];

export function Decide({ id, qty, place, text }: { id: string; qty: string; place: string; text: Text }) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [refuseError, setRefuseError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [approving, setApproving] = useState(false);

  return (
    <section aria-labelledby="decide" className="mt-4 rounded-card bg-surface p-4 shadow-card md:p-5">
      <h2 id="decide" className="text-heading">{text.decideTitle}</h2>
      <p className="mt-1 text-body-sm text-text-muted">{fill(text.decideText, { qty, place })}</p>
      <div className="mt-3 flex flex-wrap gap-3">
        <button
          type="button"
          disabled={pending}
          onClick={() => {
            setError(null);
            setApproving(true);
            start(async () => {
              const result = await decideWriteOff(id, true);
              setApproving(false);
              if (result.ok) router.refresh();
              else setError(text.decideFails[result.reason]);
            });
          }}
          className={primaryButton}
        >
          <Check size={18} strokeWidth={2} aria-hidden="true" />
          {approving ? text.approving : text.approve}
        </button>
        <button
          type="button"
          disabled={pending}
          onClick={() => {
            setError(null);
            setRefuseError(null);
            dialog.current?.showModal();
          }}
          className={dangerButton}
        >
          <X size={18} strokeWidth={2} aria-hidden="true" />
          {text.refuse}
        </button>
      </div>
      {error && <p role="alert" className="mt-3 rounded-control bg-danger-bg px-4 py-3 text-body-sm text-danger">{error}</p>}
      <ReasonDialog
        dialog={dialog}
        title={text.refuseTitle}
        body={text.refuseText}
        label={text.refuseLabel}
        confirm={text.refuse}
        keep={text.keep}
        pending={pending}
        error={refuseError}
        onConfirm={(note) =>
          start(async () => {
            const result = await decideWriteOff(id, false, note);
            if (result.ok) {
              dialog.current?.close();
              router.refresh();
            } else setRefuseError(text.decideFails[result.reason]);
          })
        }
      />
    </section>
  );
}

export function Withdraw({ id, text }: { id: string; text: Text }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <section aria-labelledby="withdraw" className="mt-4 rounded-card bg-surface p-4 shadow-card md:p-5">
      <h2 id="withdraw" className="text-heading">{text.withdrawTitle}</h2>
      <p className="mt-1 text-body-sm text-text-muted">{text.withdrawText}</p>
      <button
        type="button"
        disabled={pending}
        onClick={() => {
          if (!window.confirm(text.withdrawConfirm)) return;
          setError(null);
          start(async () => {
            const result = await withdrawWriteOff(id);
            if (result.ok) router.refresh();
            else setError(text.decideFails[result.reason]);
          });
        }}
        className={`${secondaryButton} mt-3`}
      >
        <Undo2 size={18} strokeWidth={2} aria-hidden="true" />
        {pending ? text.withdrawing : text.withdraw}
      </button>
      {error && <p role="alert" className="mt-3 rounded-control bg-danger-bg px-4 py-3 text-body-sm text-danger">{error}</p>}
    </section>
  );
}
