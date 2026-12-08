"use client";

import { ImagePlus, LoaderCircle, Search, Trash2, Upload, X } from "lucide-react";
import { useRef, useState, useTransition } from "react";
import { fill, type Messages } from "@/lib/i18n";
import type { OnlinePhoto } from "@/lib/photo-rules";
import type { PhotoCredit } from "@/lib/photo-search";
import type { PhotoProblem, SearchResult } from "@/app/(app)/inventory/photo-actions";
import { secondaryButton } from "@/app/(app)/settings/staff/staff-ui";

// The photo card for categories (T8) and products: find a free photo online
// (CC0 / public domain only), upload one from the device, or remove it. What
// happens with the choice is up to the caller: save it now (an existing
// category or product), or keep it until the new product is saved.

type Text = Messages["catalog"];

const PROBLEM: Record<PhotoProblem, keyof Text> = {
  notAllowed: "notAllowed",
  badName: "badName",
  searchFailed: "searchFailed",
  badPhoto: "badPhoto",
  failed: "photoFailed",
};

/** Photos are made at most 800px wide (WebP) before they are sent: fast on slow data, under the 1 MB limit. */
const MAX_WIDTH = 800;

export async function shrinkPhoto(file: File): Promise<File> {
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

/** Each returns null when it worked, or what went wrong. */
export type PhotoHandlers = {
  search: (words: string) => Promise<SearchResult>;
  choose: (photo: OnlinePhoto) => Promise<PhotoProblem | null>;
  upload: (file: File) => Promise<PhotoProblem | null>;
  remove: () => Promise<PhotoProblem | null>;
};

type Props = {
  /** For the photo's alt text. */
  name: string;
  /** The first search words. */
  query: string;
  photoUrl: string | null;
  credit: PhotoCredit | null;
  canEdit: boolean;
  /** Shown when there is no photo yet. */
  emptyText: string;
  /** "wide" for category tiles (3:2), "square" for products. */
  shape?: "wide" | "square";
  /** Extra line under the photo, e.g. "Saved with the product". */
  hint?: string;
  handlers: PhotoHandlers;
  text: Text;
};

export function PhotoPicker({ name, query, photoUrl, credit, canEdit, emptyText, shape = "wide", hint, handlers, text }: Props) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [picking, setPicking] = useState(false);
  const [words, setWords] = useState(query);
  const [results, setResults] = useState<OnlinePhoto[] | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [searching, startSearch] = useTransition();
  const [saving, startSave] = useTransition();
  const [chosen, setChosen] = useState<string | null>(null);

  const problem = (reason: PhotoProblem | null) => setNote(reason ? (text[PROBLEM[reason]] as string) : null);
  const box = shape === "square" ? "aspect-square" : "aspect-[3/2]";

  function search(forWords = words) {
    setNote(null);
    setResults(null);
    startSearch(async () => {
      const result = await handlers.search(forWords);
      if (result.ok) setResults(result.photos);
      else problem(result.reason);
    });
  }

  function choose(photo: OnlinePhoto) {
    setChosen(photo.id);
    startSave(async () => {
      const reason = await handlers.choose(photo);
      setChosen(null);
      problem(reason);
      if (!reason) {
        setPicking(false);
        setResults(null);
      }
    });
  }

  function upload(file: File | undefined) {
    if (!file) return;
    setNote(null);
    startSave(async () => {
      let small: File;
      try {
        small = await shrinkPhoto(file);
      } catch {
        return problem("badPhoto");
      }
      problem(await handlers.upload(small));
    });
  }

  function remove() {
    startSave(async () => problem(await handlers.remove()));
  }

  return (
    <section className="rounded-card bg-surface p-5 shadow-card md:p-6">
      <h2 className="mb-3 flex items-center gap-2 text-heading">
        <ImagePlus size={22} strokeWidth={1.9} aria-hidden="true" className="text-green" />
        {text.photoTitle}
      </h2>

      <div className={`grid gap-4 ${shape === "square" ? "sm:grid-cols-[11rem_minmax(0,1fr)]" : "sm:grid-cols-[16rem_minmax(0,1fr)]"}`}>
        <div className={`relative ${box} overflow-hidden rounded-control bg-green-tint max-sm:max-w-56`}>
          {photoUrl ? (
            // Our own small public file, or a local preview (blob:); a plain img is right here.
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
            !photoUrl && <p className="text-body-sm text-text-muted">{emptyText}</p>
          )}
          {hint && <p className="mt-1 text-caption text-text-muted">{hint}</p>}
          {canEdit && (
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  // Start from the name typed so far if nothing was searched yet.
                  const start = words.trim() ? words : query;
                  setWords(start);
                  setPicking(true);
                  if (!results && !searching && start.trim()) search(start);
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
          {note && <p role="alert" className="mt-2 text-body-sm text-danger">{note}</p>}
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
          {/* Not a <form>: this card can sit inside the product form. Enter searches. */}
          <div className="mt-2 flex items-end gap-2">
            <label className="min-w-0 flex-1">
              <span className="text-label">{text.searchWords}</span>
              <input
                type="search"
                value={words}
                onChange={(event) => setWords(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    if (words.trim()) search();
                  }
                }}
                maxLength={60}
                autoFocus
                className="mt-1 h-11 w-full rounded-control border border-input-border bg-surface px-3 text-body-sm"
              />
            </label>
            <button
              type="button"
              onClick={() => search()}
              disabled={searching || !words.trim()}
              className="inline-flex h-11 shrink-0 items-center gap-2 rounded-control bg-green px-4 text-body-sm font-semibold text-white hover:bg-green-hover disabled:cursor-wait disabled:opacity-70"
            >
              {searching ? <LoaderCircle size={18} strokeWidth={2} aria-hidden="true" className="animate-spin" /> : <Search size={18} strokeWidth={2} aria-hidden="true" />}
              {text.search}
            </button>
          </div>

          {searching && (
            <div aria-busy="true">
              <p role="status" className="mt-3 text-body-sm text-text-muted">{text.searching}</p>
              <ul className="mt-3 grid animate-pulse grid-cols-2 gap-3 sm:grid-cols-3">
                {Array.from({ length: 6 }, (_, i) => <li key={i} className={`${box} rounded-control bg-divider`} />)}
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
                    className={`group relative block ${box} w-full overflow-hidden rounded-control bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green disabled:cursor-wait`}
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
