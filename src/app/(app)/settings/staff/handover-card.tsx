"use client";

import { Check, Copy, KeyRound, QrCode } from "lucide-react";
import { useState } from "react";
import { fill, type Messages } from "@/lib/i18n";
import type { Handover } from "@/lib/staff";

/**
 * What Super Admin gives a new staff member (or one whose password was reset):
 * the temporary password and a QR code that logs them in on their phone.
 * Shown once; leaving the page loses it on purpose.
 */
export function HandoverCard({ handover, text, title, children }: { handover: Handover; text: Messages["staff"]; title: string; children?: React.ReactNode }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(handover.password);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // No clipboard (old browser or not https): the password is on screen to read out.
    }
  }

  return (
    <section role="status" className="rounded-card bg-surface p-5 shadow-card md:p-6">
      <h2 className="flex items-center gap-2 text-heading">
        <span className="flex size-8 items-center justify-center rounded-full bg-good-bg text-good">
          <Check size={18} strokeWidth={2.2} aria-hidden="true" />
        </span>
        {fill(title, { name: handover.name })}
      </h2>
      <p className="mt-2 text-body-sm text-text-muted">{text.createdText}</p>

      <div className="mt-4 flex flex-col gap-5 md:flex-row md:items-start">
        <div className="flex-1">
          <p className="text-label text-text-muted">{text.email}</p>
          <p className="text-body font-medium break-all">{handover.email}</p>

          <p className="mt-3 flex items-center gap-1.5 text-label text-text-muted">
            <KeyRound size={15} strokeWidth={1.9} aria-hidden="true" />
            {text.tempPassword}
          </p>
          <div className="mt-1 flex items-center gap-2">
            <code className="rounded-control bg-surface-muted px-3 py-2 font-mono text-heading tracking-wide">{handover.password}</code>
            <button
              type="button"
              onClick={copy}
              className="flex h-10 items-center gap-1.5 rounded-control px-3 text-body-sm font-semibold text-green hover:bg-green-tint"
            >
              {copied ? <Check size={18} strokeWidth={2} aria-hidden="true" /> : <Copy size={18} strokeWidth={1.9} aria-hidden="true" />}
              {copied ? text.copied : text.copy}
            </button>
          </div>
        </div>

        {handover.qrSvg && (
          <div className="flex flex-col items-center gap-2 md:w-60">
            <p className="flex items-center gap-1.5 text-label font-semibold">
              <QrCode size={16} strokeWidth={1.9} aria-hidden="true" />
              {text.qrTitle}
            </p>
            <div
              role="img"
              aria-label={text.qrTitle}
              className="size-52 rounded-control border border-divider bg-white p-2 [&_svg]:size-full"
              // The SVG is made on our server by the qrcode library, from our own link.
              dangerouslySetInnerHTML={{ __html: handover.qrSvg }}
            />
            <p className="text-center text-caption text-text-muted">{fill(text.qrText, { name: handover.name })}</p>
          </div>
        )}
      </div>

      {children && <div className="mt-5 flex flex-wrap gap-3">{children}</div>}
    </section>
  );
}
