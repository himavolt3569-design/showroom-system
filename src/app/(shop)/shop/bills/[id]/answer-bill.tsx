"use client";

import { CircleCheck, MessageSquareWarning } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { ReasonDialog } from "../../../../(app)/purchase/reason-dialog";
import { dangerButton, primaryButton, secondaryButton } from "../../../../(app)/settings/staff/staff-ui";
import type { Messages } from "@/lib/i18n";
import { answerBill } from "../../actions";

/** "I received it" (asks once more) and "Something is wrong" (asks what). Final once sent. */
export function AnswerBill({ id, text }: { id: string; text: Messages["shopApp"] }) {
  const router = useRouter();
  const wrong = useRef<HTMLDialogElement>(null);
  const [sure, setSure] = useState(false);
  const [inDialog, setInDialog] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const send = (ok: boolean, note: string | null) =>
    start(async () => {
      setError(null);
      const result = await answerBill(id, ok, note);
      if (result.ok) {
        wrong.current?.close();
        setInDialog(false);
        router.refresh();
      } else setError(text.fails[result.reason]);
    });

  return (
    <div className="mt-3">
      {sure ? (
        <div className="flex flex-wrap gap-2.5">
          <button type="button" disabled={pending} onClick={() => { setInDialog(false); send(true, null); }} className={primaryButton}>
            <CircleCheck size={20} strokeWidth={2} aria-hidden="true" />
            {pending ? text.sending : text.receivedSure}
          </button>
          <button type="button" disabled={pending} onClick={() => setSure(false)} className={secondaryButton}>{text.back}</button>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2.5">
          <button type="button" onClick={() => setSure(true)} className={primaryButton}>
            <CircleCheck size={20} strokeWidth={2} aria-hidden="true" />
            {text.received}
          </button>
          <button type="button" onClick={() => { setError(null); setInDialog(true); wrong.current?.showModal(); }} className={dangerButton}>
            <MessageSquareWarning size={20} strokeWidth={2} aria-hidden="true" />
            {text.wrong}
          </button>
        </div>
      )}
      {error && !inDialog && <p role="alert" className="mt-2 text-body-sm text-danger">{error}</p>}
      <ReasonDialog
        dialog={wrong}
        title={text.wrong}
        body={text.wrongText}
        label={text.wrongLabel}
        confirm={pending ? text.sending : text.send}
        keep={text.back}
        pending={pending}
        error={error}
        onConfirm={(note) => send(false, note)}
      />
    </div>
  );
}
