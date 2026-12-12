"use client";

import { Printer as PrinterIcon } from "lucide-react";
import { useId, useState } from "react";
import { Receipt, ReceiptPrint, type ReceiptText } from "@/components/receipt";
import { Select } from "@/components/select";
import type { Lang, Messages } from "@/lib/i18n";
import type { Printer } from "@/lib/label-rules";
import type { ReceiptData } from "@/lib/receipt-rules";
import { primaryButton } from "../../settings/staff/staff-ui";

/**
 * The sale's receipt (T23c): a preview as it prints, a printer choice and
 * "Print again". Anyone who can read the sale may print it again (developer,
 * 2026-12-10); a reprint says COPY at the top. Ctrl+P prints it too.
 */
export function PrintAgain({ data, printers, lang, text, receiptText }: {
  data: ReceiptData; printers: Printer[]; lang: Lang; text: Messages["sales"]; receiptText: ReceiptText;
}) {
  const id = useId();
  const [printer, setPrinter] = useState<Printer>(printers[0]);
  const [round, setRound] = useState(0);
  return (
    <section aria-labelledby={`${id}-title`} className="min-w-0 rounded-card bg-surface p-4 shadow-card md:p-5">
      <h2 id={`${id}-title`} className="text-heading">{text.receiptTitle}</h2>
      <div className="mt-3 flex flex-wrap items-end gap-3">
        {printers.length > 1 && (
          <div className="min-w-40 flex-1">
            <label htmlFor={`${id}-printer`} className="text-label">{text.printer}</label>
            <Select
              id={`${id}-printer`}
              value={printer}
              options={printers.map((p) => ({ value: p, label: text.printers[p] }))}
              onChange={(v) => setPrinter(v as Printer)}
            />
          </div>
        )}
        <button type="button" onClick={() => setRound((r) => r + 1)} className={primaryButton}>
          <PrinterIcon size={18} strokeWidth={1.9} aria-hidden="true" />
          {text.printAgain}
        </button>
      </div>
      <p className="mt-2 text-caption text-text-muted">{text.copyNote}</p>

      {/* An 80mm receipt is wider than a small phone's card: shown a little smaller there (the printout is not). */}
      <div className="mt-4 overflow-x-auto rounded-card bg-surface-muted p-4">
        <div className="mx-auto w-fit shadow-card max-[400px]:[zoom:0.85]">
          <Receipt data={data} printer={printer === "a4" ? "80" : printer} copy lang={lang} text={receiptText} />
        </div>
      </div>

      <ReceiptPrint data={data} printer={printer} copy printNow={round} lang={lang} text={receiptText} />
    </section>
  );
}
