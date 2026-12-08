"use client";

import { ImagePlus, LoaderCircle, Search, Trash2, Upload, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { fill, type Messages } from "@/lib/i18n";
import type { OnlinePhoto } from "@/lib/photo-rules";
import type { PhotoCredit } from "@/lib/photo-search";
import { secondaryButton } from "../../../settings/staff/staff-ui";
import { Note } from "../catalog-ui";
import { chooseOnlinePhoto, removeCategoryPhoto, searchCategoryPhotos, uploadCategoryPhoto, type PhotoProblem } from "../photo-actions";

// A category's photo (T8): find a free photo online, upload one from the
// device, or remove it. Online photos are CC0 / public domain only.

type Text = Messages["catalog"];

const PROBLEM: Record<PhotoProblem, keyof Text> = {
  notAllowed: "notAllowed",
  badName: "badName",
  searchFailed: "searchFailed",
  badPhoto: "badPhoto",
  failed: "photoFailed",
};

/** Tiles are wide, so photos are made at most 800px wide (WebP) before they are sent. */
const MAX_WIDTH = 800;

async function shrink(file: File): Promise<File> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_WIDTH / bitmap.width);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("no canvas");
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", 0.82));
  if (!blob) throw new Error("no image");
  return new File([blob], blob.type === "image/webp" ? "photo.webp" : "photo.png", { type: blob.type });
}

export function PhotoCard({ categoryId, name, query, photoUrl, credit, canEdit, text }: {
  categoryId: string; name: string; query: string; photoUrl: string | null; credit: PhotoCredit | null; canEdit: boolean; text: Text;
}) {
  const router = useRouter();
  const fileInput = useRef<HTMLInputElement>(null);
  const [picking, setPicking] = useState(false);
  const [words, setWords] = useState(query);
  const [results, setResults] = useState<OnlinePhoto[] | null>(null);
  const [note, setNote] = useState<{ good: boolean; text: string } | null>(null);
  const [searching, startSearch] = useTransition();
  const [saving, startSave] = useTransition();
  const [chosen, setChosen] = useState<string | null>(null);

  const problem = (reason: PhotoProblem) => setNote({ good: false, text: text[PROBLEM[reason]] as string });

  function search() {
    setNote(null);
    setResults(null);
    startSearch(async () => {
      const result = await searchCategoryPhotos(words);
      if (result.ok) setResults(result.photos);
      else problem(result.reason);
    });
  }

  function choose(photo: OnlinePhoto) {
    setChosen(photo.id);
    startSave(async () => {
      const result = await chooseOnlinePhoto(categoryId, photo.id);
      setChosen(null);
      if (!result.ok) return problem(result.reason);
      setPicking(false);
      setResults(null);
      router.refresh();
    });
  }

  function upload(file: File | undefined) {
    if (!file) return;
    setNote(null);
    startSave(async () => {
      let small: File;
      try {
        small = await shrink(file);
      } catch {
        return problem("badPhoto");
      }
      const form = new FormData();
      form.set("photo", small);
      const result = await uploadCategoryPhoto(categoryId, form);
      if (!result.ok) return problem(result.reason);
      router.refresh();
    });
  }

  function remove() {
    startSave(async () => {
      const result = await removeCategoryPhoto(categoryId);
      if (!result.ok) return problem(result.reason);
      router.refresh();
    });
  }

  return (
    <section className="rounded-card bg-surface p-5 shadow-card md:p-6">
      <h2 className="mb-3 flex items-center gap-2 text-heading">
        <ImagePlus size={22} strokeWidth={1.9} aria-hidden="true" className="text-green" />
        {text.photoTitle}
      </h2>

      <div className="grid gap-4 sm:grid-cols-[16rem_minmax(0,1fr)]">
        <div className="relative aspect-[3/2] overflow-hidden rounded-control bg-green-tint">
          {photoUrl ? (
            // A public file from our own storage, already small; a plain img is enough.
            // eslint-disable-next-line @next/next/no-img-element
            <img src={photoUrl} alt={name} className="size-full object-cover" />
          ) : (
            <span className="flex size-full items-center justify-center text-green">
              <ImagePlus size={40} strokeWidth={1.5} aria-hidden="true" />
            </span>
          )}
          {saving && (
            <span className="absolute inset-0 flex items-center justify-center bg-surface/70">
              <LoaderCircle size={28} strokeWidth={2} aria-label={text.savingPhoto} className="animate-spin text-green" />
            </span>
          )}
        </div>
        <div className="min-w-0">
          {photoUrl && credit ? (
            <p className="text-caption text-text-muted">
              {credit.url ? (
                <a href={credit.url} target="_blank" rel="noopener noreferrer" className="hover:underline">
                  {fill(text.credit, { title: credit.title || name, creator: credit.creator || "—", license: credit.license.toUpperCase(), source: credit.source })}
                </a>
              ) : (
                fill(text.credit, { title: credit.title || name, creator: credit.creator || "—", license: credit.license.toUpperCase(), source: credit.source })
              )}
            </p>
          ) : (
            !photoUrl && <p className="text-body-sm text-text-muted">{text.noPhoto}</p>
          )}
          {canEdit && (
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  setPicking(true);
                  if (!results && !searching) search();
                }}
                disabled={saving}
                className={secondaryButton}
              >
                <Search size={18} strokeWidth={1.9} aria-hidden="true" />
                {text.findPhotos}
              </button>
              <button type="button" onClick={() => fileInput.current?.click()} disabled={saving} className={secondaryButton}>
                <Upload size={18} strokeWidth={1.9} aria-hidden="true" />
                {text.upload}
              </button>
              {photoUrl && (
                <button type="button" onClick={remove} disabled={saving} className="inline-flex h-12 items-center gap-2 rounded-control px-3 text-body-sm font-semibold text-danger hover:bg-danger-bg md:h-10">
                  <Trash2 size={18} strokeWidth={1.9} aria-hidden="true" />
                  {text.removePhoto}
                </button>
              )}
              <input
                ref={fileInput}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                aria-label={text.upload}
                className="sr-only"
                tabIndex={-1}
                onChange={(event) => {
                  upload(event.target.files?.[0]);
                  event.target.value = "";
                }}
              />
            </div>
          )}
          <Note note={note} />
        </div>
      </div>

      {picking && (
        <div className="mt-5 border-t border-divider pt-4">
          <div className="flex items-start justify-between gap-3">
            <p className="text-caption text-text-muted">{text.freeNote}</p>
            <button type="button" onClick={() => setPicking(false)} aria-label={text.close} className="-mt-2 flex size-10 shrink-0 items-center justify-center rounded-control text-text-muted hover:bg-surface-muted">
              <X size={20} strokeWidth={1.9} aria-hidden="true" />
            </button>
          </div>
          <form
            className="mt-2 flex items-end gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              search();
            }}
          >
            <label className="min-w-0 flex-1">
              <span className="text-label">{text.searchWords}</span>
              <input
                value={words}
                onChange={(event) => setWords(event.target.value)}
                maxLength={60}
                required
                autoFocus
                className="mt-1 h-11 w-full rounded-control border border-input-border bg-surface px-3 text-body-sm"
              />
            </label>
            <button type="submit" disabled={searching} className="inline-flex h-11 shrink-0 items-center gap-2 rounded-control bg-green px-4 text-body-sm font-semibold text-white hover:bg-green-hover disabled:cursor-wait disabled:opacity-70">
              {searching ? <LoaderCircle size={18} strokeWidth={2} aria-hidden="true" className="animate-spin" /> : <Search size={18} strokeWidth={2} aria-hidden="true" />}
              {text.search}
            </button>
          </form>

          {searching && (
            <div aria-busy="true">
              <p role="status" className="mt-3 text-body-sm text-text-muted">{text.searching}</p>
              <ul className="mt-3 grid animate-pulse grid-cols-2 gap-3 sm:grid-cols-3">
                {Array.from({ length: 6 }, (_, i) => <li key={i} className="aspect-[3/2] rounded-control bg-divider" />)}
              </ul>
            </div>
          )}
          {results && results.length === 0 && <p className="mt-3 text-body-sm text-text-muted">{text.noPhotos}</p>}
          {results && results.length > 0 && (
            <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
              {results.map((photo) => (
                <li key={photo.id}>
                  <button
                    type="button"
                    onClick={() => choose(photo)}
                    disabled={saving}
                    aria-label={fill(text.usePhoto, { title: photo.title || words })}
                    title={photo.title}
                    className="group relative block aspect-[3/2] w-full overflow-hidden rounded-control bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green disabled:cursor-wait"
                  >
                    {/* Shown straight from Openverse while choosing; the chosen one is copied to our storage. */}
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={photo.thumb} alt="" loading="lazy" className="size-full object-cover transition-transform duration-200 group-hover:scale-105" />
                    {chosen === photo.id && (
                      <span className="absolute inset-0 flex items-center justify-center bg-surface/70">
                        <LoaderCircle size={26} strokeWidth={2} aria-hidden="true" className="animate-spin text-green" />
                      </span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
