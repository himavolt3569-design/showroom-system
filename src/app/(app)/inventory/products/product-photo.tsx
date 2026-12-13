"use client";

import { Camera, LoaderCircle, Trash2 } from "lucide-react";
import { useState, useTransition } from "react";
import { shrinkPhoto } from "@/components/photo-picker";
import type { Messages } from "@/lib/i18n";
import type { PhotoProblem } from "../photo-actions";

/**
 * The product's photo: one big box to tap (a phone offers the camera or its
 * pictures; a laptop also takes a file dropped on it). No online search here
 * (client, 2026-12-12); categories still have it. Branches use it too (T28).
 */
export function ProductPhoto({ name, photoUrl, credit, hint, onUpload, onRemove, onBusy, text, catalogText }: {
  name: string; photoUrl: string | null;
  /** Who made an online photo chosen before the search was taken out. */
  credit: string | null;
  hint: string;
  onUpload: (file: File) => Promise<PhotoProblem | null>;
  /** Left out: no Remove button. */
  onRemove?: () => Promise<PhotoProblem | null>;
  /** Told while the photo is being made small, so a form can hold its Save. */
  onBusy?: (busy: boolean) => void;
  text: Pick<Messages["products"], "photoAdd" | "photoChange">; catalogText: Messages["catalog"];
}) {
  const [saving, startSaving] = useTransition();
  const [problem, setProblem] = useState<PhotoProblem | null>(null);

  function upload(file: File | undefined) {
    if (!file) return;
    setProblem(null);
    onBusy?.(true);
    startSaving(async () => {
      const small = await shrinkPhoto(file).catch(() => null);
      onBusy?.(false);
      setProblem(small ? await onUpload(small) : "badPhoto");
    });
  }

  return (
    <section aria-label={catalogText.photoTitle}>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
        <div className="relative flex min-h-28 min-w-0 items-center sm:flex-1 gap-4 rounded-card border-2 border-dashed border-input-border bg-green-tint/40 p-3 transition-colors hover:border-green hover:bg-green-tint has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-green">
          <span className="flex size-22 shrink-0 items-center justify-center overflow-hidden rounded-control bg-surface text-green">
            {saving ? (
              <LoaderCircle size={28} strokeWidth={2} aria-label={catalogText.savingPhoto} className="animate-spin" />
            ) : photoUrl ? (
              // Our own small public file, or a local preview (blob:); a plain img is right here.
              // eslint-disable-next-line @next/next/no-img-element
              <img src={photoUrl} alt={name} className="size-full object-cover" />
            ) : (
              <Camera size={34} strokeWidth={1.7} aria-hidden="true" />
            )}
          </span>
          <span className="min-w-0">
            <span className="block text-body font-semibold text-green">{photoUrl ? text.photoChange : text.photoAdd}</span>
            <span className="block text-body-sm text-text-muted">{hint}</span>
            {credit && <span className="block text-caption text-text-muted">{credit}</span>}
          </span>
          {/* Covers the whole box, so a tap or a dropped file anywhere in it works. */}
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            aria-label={photoUrl ? text.photoChange : text.photoAdd}
            disabled={saving}
            onChange={(event) => {
              upload(event.target.files?.[0]);
              event.target.value = "";
            }}
            className="absolute inset-0 size-full cursor-pointer opacity-0 disabled:cursor-wait"
          />
        </div>
        {photoUrl && onRemove && (
          <button
            type="button"
            disabled={saving}
            onClick={() => startSaving(async () => setProblem(await onRemove()))}
            className="inline-flex h-11 shrink-0 items-center gap-2 self-start rounded-control px-3 sm:self-center text-body-sm font-semibold text-danger hover:bg-danger-bg"
          >
            <Trash2 size={18} strokeWidth={1.9} aria-hidden="true" />
            {catalogText.removePhoto}
          </button>
        )}
      </div>
      {problem && <p role="alert" className="mt-2 text-body-sm text-danger">{catalogText[problem === "failed" ? "photoFailed" : problem]}</p>}
    </section>
  );
}
