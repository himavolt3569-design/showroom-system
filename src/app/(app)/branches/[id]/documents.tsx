"use client";

import { Camera, FileImage, LoaderCircle, Trash2 } from "lucide-react";
import { useId, useRef, useState, useTransition } from "react";
import { shrinkPhoto } from "@/components/photo-picker";
import { fill, type Messages } from "@/lib/i18n";
import type { ShopDocument } from "@/lib/shops";
import { checkDocName, MAX_PAPER_BYTES, MAX_PAPERS } from "@/lib/validation/shop";
import { ConfirmDialog, Note } from "../../inventory/categories/catalog-ui";
import { primaryButton, secondaryButton } from "../../settings/staff/staff-ui";
import { addShopDocument, removeShopDocument, type ShopFail } from "../actions";

/** Wide enough to read a paper; the narrower one is for a photo still too big to send. */
const WIDTHS = [1600, 1200];

/** The photo made small enough to send, or null when it can't be read as a picture. */
async function smallPaper(file: File): Promise<File | null> {
  for (const width of WIDTHS) {
    const small = await shrinkPhoto(file, width).catch(() => null);
    if (small && small.size <= MAX_PAPER_BYTES) return small;
  }
  return null;
}

/** A branch's papers (T29): tap "Add a paper", name the photo, save. Removed ones go to Deleted items. */
export function Documents({ shopId, papers, mayEdit, text }: {
  shopId: string; papers: ShopDocument[]; mayEdit: boolean; text: Messages["branches"];
}) {
  const naming = useRef<HTMLDialogElement>(null);
  const asking = useRef<HTMLDialogElement>(null);
  const [preparing, setPreparing] = useState(false);
  const [picked, setPicked] = useState<{ file: File; url: string } | null>(null);
  const [name, setName] = useState("");
  const [removing, setRemoving] = useState<ShopDocument | null>(null);
  // One message for the card, one for the naming box on top of it.
  const [problem, setProblem] = useState<ShopFail | null>(null);
  const [nameProblem, setNameProblem] = useState<ShopFail | null>(null);
  const [saving, startSaving] = useTransition();
  const id = useId();

  async function pick(file: File | undefined) {
    if (!file) return;
    setProblem(null);
    setPreparing(true);
    const small = await smallPaper(file);
    setPreparing(false);
    if (!small) return setProblem("badPhoto");
    setPicked({ file: small, url: URL.createObjectURL(small) });
    setName("");
    setNameProblem(null);
    naming.current?.showModal();
  }

  function save() {
    if (!picked) return;
    if (!checkDocName(name)) return setNameProblem("badDocName");
    setNameProblem(null);
    const data = new FormData();
    data.set("photo", picked.file);
    data.set("name", name);
    startSaving(async () => {
      const result = await addShopDocument(shopId, data);
      if (result.ok) naming.current?.close();
      else setNameProblem(result.reason);
    });
  }

  return (
    <section aria-labelledby="papers" className="rounded-card bg-surface p-4 shadow-card md:p-5">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="papers" className="text-heading">{text.papers}</h2>
        <span className="text-caption text-text-muted">{fill(text.papersCount, { count: papers.length, max: MAX_PAPERS })}</span>
      </div>
      <p className="text-body-sm text-text-muted">{text.papersText}</p>

      {papers.length === 0 && !mayEdit && <p className="mt-3 text-body-sm text-text-muted">{text.noPapers}</p>}
      <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
        {papers.map((paper) => (
          <li key={paper.id} className="overflow-hidden rounded-card border border-divider">
            <a href={paper.url ?? undefined} target="_blank" rel="noopener noreferrer" aria-label={fill(text.openPaper, { name: paper.name })} className="block h-28 bg-surface-muted">
              {paper.url ? (
                // A signed link that expires (private bucket), so next/image can't cache it.
                // eslint-disable-next-line @next/next/no-img-element
                <img src={paper.url} alt="" className="size-full object-cover" />
              ) : (
                <FileImage size={32} strokeWidth={1.6} aria-hidden="true" className="m-auto h-full text-text-muted" />
              )}
            </a>
            <div className="flex min-h-11 items-center gap-1 pl-3">
              <span title={paper.name} className="min-w-0 flex-1 truncate text-body-sm">{paper.name}</span>
              {mayEdit && (
                <button
                  type="button"
                  aria-label={fill(text.removePaper, { name: paper.name })}
                  onClick={() => {
                    setProblem(null);
                    setRemoving(paper);
                    asking.current?.showModal();
                  }}
                  className="flex size-11 shrink-0 items-center justify-center rounded-control text-danger hover:bg-danger-bg"
                >
                  <Trash2 size={18} strokeWidth={1.9} aria-hidden="true" />
                </button>
              )}
            </div>
          </li>
        ))}
        {mayEdit && papers.length < MAX_PAPERS && (
          <li className="relative flex min-h-39 flex-col items-center justify-center gap-2 rounded-card border-2 border-dashed border-input-border bg-green-tint/40 text-green transition-colors hover:border-green hover:bg-green-tint has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-green">
            {preparing ? (
              <LoaderCircle size={28} strokeWidth={2} aria-hidden="true" className="animate-spin" />
            ) : (
              <Camera size={28} strokeWidth={1.7} aria-hidden="true" />
            )}
            <span className="text-body-sm font-semibold">{text.addPaper}</span>
            {/* Covers the whole box, so a tap or a dropped file anywhere in it works. */}
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              aria-label={text.addPaper}
              disabled={preparing}
              onChange={(event) => {
                void pick(event.target.files?.[0]);
                event.target.value = "";
              }}
              className="absolute inset-0 size-full cursor-pointer opacity-0 disabled:cursor-wait"
            />
          </li>
        )}
      </ul>
      <Note note={problem && { good: false, text: text.fails[problem] }} />

      <dialog
        ref={naming}
        aria-label={text.addPaper}
        onClose={() => {
          if (picked) URL.revokeObjectURL(picked.url);
          setPicked(null);
        }}
        className="m-auto w-[min(26rem,calc(100vw-2rem))] rounded-card bg-surface p-6 text-charcoal shadow-sheet backdrop:bg-charcoal/40"
      >
        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            save();
          }}
        >
          <h2 className="text-heading">{text.addPaper}</h2>
          {picked && (
            // A local preview (blob:): not for next/image.
            // eslint-disable-next-line @next/next/no-img-element
            <img src={picked.url} alt="" className="mt-3 h-48 w-full rounded-control bg-surface-muted object-contain" />
          )}
          <label htmlFor={`${id}-name`} className="mt-4 block text-label">{text.paperName}</label>
          <input
            id={`${id}-name`} autoComplete="off" maxLength={60} value={name}
            onChange={(event) => setName(event.target.value)}
            aria-invalid={nameProblem === "badDocName" || undefined} aria-describedby={`${id}-hint`}
            className="mt-1.5 h-12 w-full rounded-control border border-input-border bg-surface px-4 text-body aria-invalid:border-danger md:h-11"
          />
          <p id={`${id}-hint`} className="mt-1 text-caption text-text-muted">{text.paperNameHint}</p>
          <Note note={nameProblem && { good: false, text: text.fails[nameProblem] }} />
          <div className="mt-5 flex flex-wrap justify-end gap-3">
            <button type="button" onClick={() => naming.current?.close()} className={secondaryButton}>{text.cancel}</button>
            <button type="submit" disabled={saving} className={primaryButton}>{saving ? text.saving : text.savePaper}</button>
          </div>
        </form>
      </dialog>

      <ConfirmDialog
        dialog={asking}
        title={fill(text.removePaperTitle, { name: removing?.name ?? "" })}
        body={text.removePaperText}
        confirm={text.remove}
        cancel={text.cancel}
        pending={saving}
        onConfirm={() =>
          startSaving(async () => {
            const result = await removeShopDocument(removing!.id);
            asking.current?.close();
            if (!result.ok) setProblem(result.reason);
          })
        }
      />
    </section>
  );
}
