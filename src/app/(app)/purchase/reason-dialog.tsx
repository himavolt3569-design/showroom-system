"use client";

import { useId, useState } from "react";
import { secondaryButton } from "../settings/staff/staff-ui";

/**
 * Asks why before cancelling a bill or a payment (T15): a title, a line of
 * text, a reason box (needed, up to 300 letters) and two buttons.
 */
export function ReasonDialog({ dialog, title, body, label, confirm, keep, pending, error, onConfirm }: {
  dialog: React.RefObject<HTMLDialogElement | null>;
  title: string; body: string; label: string; confirm: string; keep: string;
  pending: boolean; error: string | null; onConfirm: (reason: string) => void;
}) {
  const id = useId();
  const [reason, setReason] = useState("");
  return (
    <dialog
      ref={dialog}
      aria-label={title}
      onClose={() => setReason("")}
      className="m-auto w-[min(28rem,calc(100vw-2rem))] rounded-card bg-surface p-6 text-charcoal shadow-sheet backdrop:bg-charcoal/40"
    >
      <form
        method="dialog"
        onSubmit={(event) => {
          event.preventDefault();
          onConfirm(reason);
        }}
      >
        <h2 className="text-heading">{title}</h2>
        <p className="mt-2 text-body-sm text-text-muted">{body}</p>
        <label htmlFor={id} className="mt-4 block text-label">{label}</label>
        <input
          id={id}
          autoComplete="off"
          maxLength={300}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          aria-invalid={Boolean(error) || undefined}
          className="mt-1.5 h-12 w-full rounded-control border border-input-border bg-surface px-4 text-body aria-invalid:border-danger md:h-11"
        />
        {error && <p role="alert" className="mt-2 text-body-sm text-danger">{error}</p>}
        <div className="mt-5 flex flex-wrap justify-end gap-3">
          <button type="button" onClick={() => dialog.current?.close()} className={secondaryButton}>{keep}</button>
          <button
            type="submit"
            disabled={pending || !reason.trim()}
            className="inline-flex h-12 items-center justify-center rounded-control bg-danger px-5 text-body font-semibold text-white hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-60 md:h-10"
          >
            {confirm}
          </button>
        </div>
      </form>
    </dialog>
  );
}
