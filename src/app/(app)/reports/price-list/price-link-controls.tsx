"use client";

import { Link2, Link2Off, RefreshCw, Share2 } from "lucide-react";
import { useRef, useState, useTransition } from "react";
import type { PriceListWords } from "@/components/price-list/price-list-sheet";
import { phoneButton } from "@/components/price-list/price-list-view";
import { fill } from "@/lib/i18n";
import { ConfirmDialog, Note } from "../../inventory/categories/catalog-ui";
import { primaryButton, secondaryButton } from "../../settings/staff/staff-ui";
import { makeNewPriceLink, setPriceLinkOn } from "./actions";

// The price list's public link (T19). Share sends it through the phone's
// share sheet (WhatsApp, Viber…), or copies it where there is none (laptop).
// Prem Sir alone switches it on or off, or makes a new one (the old one stops).

type NoteState = { good: boolean; text: string } | null;

/** Share: works only while the link is on. */
export function ShareButton({ token, isOn, words }: { token: string | null; isOn: boolean; words: PriceListWords }) {
  const [note, setNote] = useState<NoteState>(null);
  const ready = isOn && token !== null;

  async function share() {
    if (!token) return;
    const url = `${window.location.origin}/p/price-list/${token}`;
    setNote(null);
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title: words.title, url });
        return;
      } catch (error) {
        // Closed the share sheet: nothing to do. Anything else: copy instead.
        if (error instanceof DOMException && error.name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      setNote({ good: true, text: words.linkCopied });
    } catch {
      setNote({ good: false, text: words.copyFailed });
    }
  }

  return (
    <>
      <button
        type="button"
        disabled={!ready}
        onClick={() => void share()}
        className={`${primaryButton} ${phoneButton} disabled:cursor-not-allowed disabled:opacity-50`}
      >
        <Share2 size={18} strokeWidth={1.9} aria-hidden="true" />
        {words.share}
      </button>
      {note && <div className="flex basis-full md:justify-end"><Note note={note} /></div>}
    </>
  );
}

/**
 * Under the header: for Prem Sir, the link's state with Switch on / off and
 * Make a new link; for staff, a line only while the link is off.
 */
export function LinkPanel({ isOn, isSuperAdmin, words }: { isOn: boolean; isSuperAdmin: boolean; words: PriceListWords }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [pending, startTransition] = useTransition();
  const [note, setNote] = useState<NoteState>(null);

  if (!isSuperAdmin) {
    if (isOn) return null;
    return (
      <p role="status" className="mb-4 flex items-center gap-2 rounded-card bg-info-bg px-4 py-3 text-body-sm text-info">
        <Link2Off size={18} strokeWidth={1.9} aria-hidden="true" className="shrink-0" />
        {words.linkOffStaff}
      </p>
    );
  }

  function run(change: () => Promise<void>) {
    setNote(null);
    startTransition(async () => {
      try {
        await change();
        dialog.current?.close();
      } catch {
        dialog.current?.close();
        setNote({ good: false, text: words.linkFailed });
      }
    });
  }

  const Icon = isOn ? Link2 : Link2Off;
  return (
    <section aria-label={fill(words.publicLink, { state: isOn ? words.linkOn : words.linkOff })} className="mb-4 rounded-card bg-surface px-4 py-3.5 shadow-card">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span aria-hidden="true" className={`flex size-10 shrink-0 items-center justify-center rounded-control ${isOn ? "bg-good-bg text-good" : "bg-surface-muted text-text-muted"}`}>
            <Icon size={20} strokeWidth={1.9} />
          </span>
          <span className="min-w-0">
            <span className="block text-body font-semibold">{fill(words.publicLink, { state: isOn ? words.linkOn : words.linkOff })}</span>
            <span className="block text-caption text-text-muted">{isOn ? words.linkOnText : words.linkOffText}</span>
          </span>
        </div>
        <div className="flex flex-wrap gap-2.5 max-md:w-full">
          <button
            type="button"
            disabled={pending}
            onClick={() => run(() => setPriceLinkOn(!isOn))}
            className={`${isOn ? secondaryButton : primaryButton} ${phoneButton}`}
          >
            {isOn ? words.switchOff : words.switchOn}
          </button>
          <button type="button" disabled={pending} onClick={() => dialog.current?.showModal()} className={`${secondaryButton} ${phoneButton}`}>
            <RefreshCw size={18} strokeWidth={1.9} aria-hidden="true" />
            {words.makeNewLink}
          </button>
        </div>
      </div>
      <Note note={note} />
      <ConfirmDialog
        dialog={dialog}
        title={words.newLinkTitle}
        body={words.newLinkText}
        confirm={words.makeIt}
        cancel={words.cancel}
        pending={pending}
        onConfirm={() => run(makeNewPriceLink)}
      />
    </section>
  );
}
