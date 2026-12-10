"use client";

import { Ban, Check, Send, Undo2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { fill, type Messages } from "@/lib/i18n";
import { ReasonDialog } from "../../../purchase/reason-dialog";
import { dangerButton, primaryButton, secondaryButton } from "../../../settings/staff/staff-ui";
import { cancelCount, decideCount, sendCount, takeBackCount } from "../actions";
import { failText } from "../new/start-form";

// The count's buttons (T18): Cancel (open: who started it, or Prem Sir), Send
// (open), Approve / Refuse (waiting: an approver who didn't work on it) and
// Take back (waiting: who sent it). Copies the write-off page's Decide / Withdraw.

type Text = Messages["counts"];

function Failure({ error }: { error: string | null }) {
  return error ? <p role="alert" className="mt-3 rounded-control bg-danger-bg px-4 py-3 text-body-sm text-danger">{error}</p> : null;
}

export function CancelCount({ id, text }: { id: string; text: Text }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <>
      <button
        type="button"
        disabled={pending}
        onClick={() => {
          if (!window.confirm(text.cancelConfirm)) return;
          setError(null);
          start(async () => {
            const result = await cancelCount(id);
            if (result.ok) router.push(`/inventory/counts/${id}`);
            else setError(failText(text, result.reason));
          });
        }}
        className={secondaryButton}
      >
        <Ban size={18} strokeWidth={1.9} aria-hidden="true" />
        {pending ? text.cancelling : text.cancel}
      </button>
      {error && <p role="alert" className="w-full rounded-control bg-danger-bg px-4 py-3 text-body-sm text-danger">{error}</p>}
    </>
  );
}

export function SendCount({ id, isAdmin, text }: { id: string; isAdmin: boolean; text: Text }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <>
      <button
        type="button"
        disabled={pending}
        onClick={() => {
          setError(null);
          start(async () => {
            const result = await sendCount(id);
            if (result.ok) router.push(`/inventory/counts/${id}`);
            else setError(failText(text, result.reason));
          });
        }}
        className={primaryButton}
      >
        <Send size={18} strokeWidth={2} aria-hidden="true" />
        {pending ? text.sending : isAdmin ? text.sendAdmin : text.send}
      </button>
      {error && <p role="alert" className="w-full rounded-control bg-danger-bg px-4 py-3 text-body-sm text-danger">{error}</p>}
    </>
  );
}

export function Decide({ id, differ, place, text }: { id: string; differ: number; place: string; text: Text }) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [refuseError, setRefuseError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [approving, setApproving] = useState(false);
  const count = differ === 1 ? text.decideOne : fill(text.decideMany, { count: differ.toLocaleString("en-IN") });

  return (
    <section aria-labelledby="decide" className="mt-4 rounded-card bg-surface p-4 shadow-card md:p-5">
      <h2 id="decide" className="text-heading">{text.decideTitle}</h2>
      <p className="mt-1 text-body-sm text-text-muted">{fill(text.decideText, { count, place })}</p>
      <div className="mt-3 flex flex-wrap gap-3">
        <button
          type="button"
          disabled={pending}
          onClick={() => {
            setError(null);
            setApproving(true);
            start(async () => {
              const result = await decideCount(id, true);
              setApproving(false);
              if (result.ok) router.refresh();
              else setError(failText(text, result.reason));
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
      <Failure error={error} />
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
            const result = await decideCount(id, false, note);
            if (result.ok) {
              dialog.current?.close();
              router.refresh();
            } else setRefuseError(failText(text, result.reason));
          })
        }
      />
    </section>
  );
}

export function TakeBack({ id, text }: { id: string; text: Text }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <section aria-labelledby="take-back" className="mt-4 rounded-card bg-surface p-4 shadow-card md:p-5">
      <h2 id="take-back" className="text-heading">{text.takeBackTitle}</h2>
      <p className="mt-1 text-body-sm text-text-muted">{text.takeBackText}</p>
      <button
        type="button"
        disabled={pending}
        onClick={() => {
          setError(null);
          start(async () => {
            const result = await takeBackCount(id);
            if (result.ok) router.refresh();
            else setError(failText(text, result.reason));
          });
        }}
        className={`${secondaryButton} mt-3`}
      >
        <Undo2 size={18} strokeWidth={2} aria-hidden="true" />
        {pending ? text.takingBack : text.takeBack}
      </button>
      <Failure error={error} />
    </section>
  );
}
