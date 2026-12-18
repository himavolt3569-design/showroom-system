"use client";

import { ArrowRight, ChevronRight, CircleAlert, CircleCheck, ImageOff, ImagePlus, Pencil, Plus, Search, SearchX, Tags, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition, type ReactNode } from "react";
import { TypeOrPick } from "@/components/type-or-pick";
import { nameKey, type NamedOption } from "@/lib/catalog-rules";
import { fill, type Messages } from "@/lib/i18n";
import { heroButton, secondaryButton } from "../../settings/staff/staff-ui";
import { pickOrAddCategory, type ChangeResult, type PickResult, type Problem } from "./actions";
import { fillMissingPhotos } from "../photo-actions";
import { EmptyState } from "@/components/visual";

// Client pieces of the Categories and Brands pages (T8).

type Text = Messages["catalog"];
const field = "h-11 min-w-0 flex-1 rounded-control border border-input-border bg-surface px-3 text-body-sm";

export function problemText(reason: Problem, text: Text): string {
  return text[reason];
}

/** Green "done" or red "problem" line under a form. */
export function Note({ note }: { note: { good: boolean; text: string } | null }) {
  if (!note) return null;
  const Icon = note.good ? CircleCheck : CircleAlert;
  return (
    <p role={note.good ? "status" : "alert"} className={`mt-2 flex items-start gap-1.5 text-body-sm ${note.good ? "text-good" : "text-danger"}`}>
      <Icon size={17} strokeWidth={2} aria-hidden="true" className="mt-0.5 shrink-0" />
      {note.text}
    </p>
  );
}

/** "Are you sure?" (DESIGN-SYSTEM.md: filled red only inside this dialog). */
export function ConfirmDialog({ dialog, title, body, confirm, cancel, pending, onConfirm }: {
  dialog: React.RefObject<HTMLDialogElement | null>;
  title: string; body: string; confirm: string; cancel: string; pending: boolean; onConfirm: () => void;
}) {
  return (
    <dialog
      ref={dialog}
      aria-label={title}
      className="m-auto w-[min(26rem,calc(100vw-2rem))] rounded-card bg-surface p-6 text-charcoal shadow-sheet backdrop:bg-charcoal/40"
    >
      <h2 className="text-heading">{title}</h2>
      <p className="mt-2 text-body-sm text-text-muted">{body}</p>
      <div className="mt-5 flex flex-wrap justify-end gap-3">
        <button type="button" onClick={() => dialog.current?.close()} className={secondaryButton}>{cancel}</button>
        <button
          type="button"
          disabled={pending}
          onClick={onConfirm}
          className="inline-flex h-12 items-center justify-center rounded-control bg-danger px-5 text-body font-semibold text-white hover:brightness-95 disabled:cursor-wait disabled:opacity-70 md:h-10"
        >
          {confirm}
        </button>
      </div>
    </dialog>
  );
}

/**
 * "Add Category": the orange button (laptop) and the round ＋ (phone) open a
 * type-or-pick box. A name that exists opens that category; a new one is added
 * and opened.
 */
export function AddCategory({ categories, text }: { categories: NamedOption[]; text: Text }) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [note, setNote] = useState<{ good: boolean; text: string } | null>(null);
  const [round, setRound] = useState(0);

  function show() {
    setNote(null);
    setRound((r) => r + 1); // a fresh, empty box each time
    dialog.current?.showModal();
  }
  function go(option: NamedOption) {
    dialog.current?.close();
    router.push(`/inventory/categories/${option.id}`);
  }

  return (
    <>
      <button type="button" onClick={show} className={`${heroButton} max-md:hidden`}>
        <Plus size={20} strokeWidth={2} aria-hidden="true" />
        {text.addCategory}
      </button>
      {/* Phone: the round orange ＋ above the bottom tabs (DESIGN-SYSTEM.md section 8). */}
      <button
        type="button"
        onClick={show}
        aria-label={text.addCategory}
        className="fixed right-4 bottom-20 z-20 flex size-14 items-center justify-center rounded-full bg-tangerine text-charcoal shadow-sheet md:hidden"
      >
        <Plus size={28} strokeWidth={2.2} aria-hidden="true" />
      </button>

      <dialog
        ref={dialog}
        aria-labelledby="add-category-title"
        className="m-auto w-[min(30rem,calc(100vw-2rem))] overflow-visible rounded-card bg-surface p-6 text-charcoal shadow-sheet backdrop:bg-charcoal/40"
      >
        <div className="flex items-start justify-between gap-3">
          <h2 id="add-category-title" className="text-heading">{text.addTitle}</h2>
          <button type="button" onClick={() => dialog.current?.close()} aria-label={text.cancel} className="-mt-1 -mr-2 flex size-10 items-center justify-center rounded-control text-text-muted hover:bg-surface-muted">
            <X size={20} strokeWidth={1.9} aria-hidden="true" />
          </button>
        </div>
        <p className="mt-1 mb-4 text-body-sm text-text-muted">{text.addText}</p>
        <TypeOrPick
          key={round}
          label={text.categoryName}
          options={categories}
          text={text.pick}
          autoFocus
          onPick={go}
          onAdd={async (name) => {
            const result: PickResult = await pickOrAddCategory(name);
            if (!result.ok) {
              setNote({ good: false, text: problemText(result.reason, text) });
              return null;
            }
            go(result.option);
            return result.option;
          }}
        />
        <Note note={note} />
      </dialog>
    </>
  );
}

export type ListedCategory = NamedOption & { subCount: number; productCount: number; photoUrl: string | null };

/** The category's photo, or a calm green placeholder. */
function CategoryPhoto({ url, className, iconSize }: { url: string | null; className: string; iconSize: number }) {
  if (url) {
    // Public, already-small files from our own storage; a plain lazy img is enough.
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={url} alt="" loading="lazy" className={`${className} bg-green-tint object-cover`} />;
  }
  return (
    <span aria-hidden="true" className={`${className} flex items-center justify-center bg-green-tint text-green`}>
      <ImageOff size={iconSize} strokeWidth={1.5} />
    </span>
  );
}

/**
 * Category tiles as in the mockup: photo, name, product count and an arrow.
 * With `searchable`, a search box filters them (all categories view).
 */
export function CategoryTiles({ categories, searchable = false, text }: { categories: ListedCategory[]; searchable?: boolean; text: Text }) {
  const [query, setQuery] = useState("");
  const key = nameKey(query);
  const shown = key ? categories.filter((c) => nameKey(c.name).includes(key)) : categories;

  return (
    <>
      {searchable && (
        <div className="mb-3 flex h-11 max-w-md items-center gap-2 rounded-full border border-divider bg-surface px-4 shadow-card">
          <Search size={18} strokeWidth={1.9} aria-hidden="true" className="text-text-muted" />
          <input
            type="search"
            aria-label={text.searchCategories}
            placeholder={text.searchCategories}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            className="min-w-0 flex-1 bg-transparent text-body-sm outline-none"
          />
        </div>
      )}
      {searchable && shown.length === 0 && <p className="text-body-sm text-text-muted">{categories.length ? text.noMatch : text.noCategories}</p>}
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:gap-4 xl:grid-cols-5">
        {shown.map((c) => (
          <li key={c.id}>
            <Link
              href={`/inventory/categories/${c.id}`}
              aria-label={fill(text.open, { name: c.name })}
              className="group flex h-full flex-col overflow-hidden rounded-card bg-surface shadow-card transition-shadow hover:shadow-sheet"
            >
              <span className="block h-28 overflow-hidden md:h-34">
                <CategoryPhoto url={c.photoUrl} iconSize={36} className="size-full transition-transform duration-300 group-hover:scale-105" />
              </span>
              <span className="flex min-h-15.5 items-center gap-2.5 px-3 py-2.5">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-body-sm font-semibold">{c.name}</span>
                  <span className="block text-caption text-text-muted">
                    {c.productCount === 1 ? text.oneProduct : fill(text.products, { count: c.productCount })}
                  </span>
                </span>
                <span aria-hidden="true" className="flex size-7.5 shrink-0 items-center justify-center rounded-full bg-green-tint text-green">
                  <ArrowRight size={16} strokeWidth={2} />
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}

/** "3 categories have no photo yet. [Find photos]": searches for them in the background. */
export function FindMissingPhotos({ count, text }: { count: number; text: Text }) {
  const [pending, startTransition] = useTransition();
  const [note, setNote] = useState<{ good: boolean; text: string } | null>(null);
  return (
    <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-body-sm text-text-muted">
      <span>{count === 1 ? text.oneMissingPhoto : fill(text.missingPhotos, { count })}</span>
      {!note?.good && (
        <button
          type="button"
          disabled={pending}
          onClick={() =>
            startTransition(async () => {
              const result = await fillMissingPhotos();
              setNote(result.ok ? { good: true, text: fill(text.findingMissing, { count: result.count }) } : { good: false, text: problemText(result.reason === "notAllowed" ? "notAllowed" : "failed", text) });
            })
          }
          className="inline-flex h-9 items-center gap-1.5 rounded-control px-2 font-semibold text-green hover:bg-green-tint disabled:opacity-70"
        >
          <ImagePlus size={17} strokeWidth={1.9} aria-hidden="true" />
          {text.findMissing}
        </button>
      )}
      <Note note={note} />
    </div>
  );
}

/** Every category, searchable (100+ of them), each opening its page. */
export function CategoryList({ categories, text }: { categories: ListedCategory[]; text: Text }) {
  const [query, setQuery] = useState("");
  const key = nameKey(query);
  const shown = key ? categories.filter((c) => nameKey(c.name).includes(key)) : categories;

  return (
    <>
      <div className="mt-2.5 flex h-10 items-center gap-2 rounded-full border border-divider px-3">
        <Search size={18} strokeWidth={1.9} aria-hidden="true" className="text-text-muted" />
        <input
          type="search"
          aria-label={text.searchCategories}
          placeholder={text.searchCategories}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          className="min-w-0 flex-1 bg-transparent text-body-sm outline-none"
        />
      </div>
      {categories.length === 0 ? (
        <EmptyState icon={Tags}>{text.noCategories}</EmptyState>
      ) : shown.length === 0 ? (
        <EmptyState icon={SearchX}>{text.noMatch}</EmptyState>
      ) : (
        <ul className="mt-2 max-h-96 overflow-y-auto">
          {shown.map((c) => (
            <li key={c.id}>
              <Link href={`/inventory/categories/${c.id}`} className="flex min-h-12 items-center gap-2.5 rounded-control px-2 py-1.5 text-body-sm hover:bg-surface-muted">
                <CategoryPhoto url={c.photoUrl} iconSize={16} className="size-9 shrink-0 rounded-control" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{c.name}</span>
                  {c.subCount > 0 && (
                    <span className="block text-caption text-text-muted">{c.subCount === 1 ? text.oneSub : fill(text.subs, { count: c.subCount })}</span>
                  )}
                </span>
                <span className="text-text-muted">{c.productCount}</span>
                <ChevronRight size={18} strokeWidth={1.9} aria-hidden="true" className="text-text-muted" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

type NameListProps = {
  items: (NamedOption & { productCount: number })[];
  canEdit: boolean;
  label: string;
  empty: string;
  text: Text;
  add: (name: string) => Promise<PickResult>;
  rename: (id: string, name: string) => Promise<ChangeResult>;
  remove: (id: string) => Promise<ChangeResult>;
};

/**
 * Sub-categories of a category, or all brands: a type-or-pick box on top (a name
 * that exists is pointed out, a new one is added), then the list with Rename
 * and Delete.
 */
export function NameList({ items, canEdit, label, empty, text, add, rename, remove }: NameListProps) {
  const router = useRouter();
  const [note, setNote] = useState<{ good: boolean; text: string } | null>(null);
  const [lit, setLit] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<NamedOption | null>(null);
  const [pending, startTransition] = useTransition();
  const dialog = useRef<HTMLDialogElement>(null);

  function point(option: NamedOption, good: string) {
    setLit(option.id);
    setNote({ good: true, text: good });
    requestAnimationFrame(() => document.getElementById(`row-${option.id}`)?.scrollIntoView({ block: "nearest", behavior: "smooth" }));
  }

  function confirmDelete() {
    if (!deleting) return;
    startTransition(async () => {
      const result = await remove(deleting.id);
      dialog.current?.close();
      setNote(result.ok ? null : { good: false, text: problemText(result.reason, text) });
      setDeleting(null);
      router.refresh();
    });
  }

  return (
    <>
      {canEdit ? (
        <TypeOrPick
          label={label}
          options={items}
          text={text.pick}
          onPick={(option) => point(option, fill(text.alreadyThere, { name: option.name }))}
          onAdd={async (name) => {
            const result = await add(name);
            if (!result.ok) {
              setNote({ good: false, text: problemText(result.reason, text) });
              return null;
            }
            router.refresh();
            point(result.option, fill(result.added ? text.added : text.alreadyThere, { name: result.option.name }));
            return { ...result.option, productCount: 0 };
          }}
        />
      ) : (
        <p className="text-body-sm text-text-muted">{text.readOnly}</p>
      )}
      <Note note={note} />

      {items.length === 0 ? (
        <EmptyState icon={Tags} className="mt-4">{empty}</EmptyState>
      ) : (
        <ul className="mt-3 border-t border-divider">
          {items.map((item) => (
            <li
              key={item.id}
              id={`row-${item.id}`}
              className={`border-b border-divider px-2 transition-colors duration-500 ${lit === item.id ? "bg-green-tint" : ""}`}
            >
              {editing === item.id ? (
                <RenameRow item={item} text={text} rename={rename} onDone={(saved) => {
                  setEditing(null);
                  if (saved) router.refresh();
                }} />
              ) : (
                <div className="flex min-h-12 items-center gap-2">
                  <span className="min-w-0 flex-1 truncate text-body-sm font-medium">{item.name}</span>
                  <span className="text-caption whitespace-nowrap text-text-muted">
                    {item.productCount === 1 ? text.oneProduct : fill(text.products, { count: item.productCount })}
                  </span>
                  {canEdit && (
                    <>
                      <IconButton label={fill(text.editName, { name: item.name })} onClick={() => setEditing(item.id)} tone="green">
                        <Pencil size={18} strokeWidth={1.9} aria-hidden="true" />
                      </IconButton>
                      <IconButton
                        label={fill(text.deleteName, { name: item.name })}
                        tone="danger"
                        onClick={() => {
                          setDeleting(item);
                          dialog.current?.showModal();
                        }}
                      >
                        <Trash2 size={18} strokeWidth={1.9} aria-hidden="true" />
                      </IconButton>
                    </>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      <ConfirmDialog
        dialog={dialog}
        title={fill(text.deleteTitle, { name: deleting?.name ?? "" })}
        body={text.deleteText}
        confirm={text.delete}
        cancel={text.cancel}
        pending={pending}
        onConfirm={confirmDelete}
      />
    </>
  );
}

function IconButton({ label, tone, onClick, children }: { label: string; tone: "green" | "danger"; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={`flex size-10 shrink-0 items-center justify-center rounded-control ${tone === "green" ? "text-green hover:bg-green-tint" : "text-danger hover:bg-danger-bg"}`}
    >
      {children}
    </button>
  );
}

function RenameRow({ item, text, rename, onDone }: {
  item: NamedOption; text: Text; rename: (id: string, name: string) => Promise<ChangeResult>; onDone: (saved: boolean) => void;
}) {
  const [problem, setProblem] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  return (
    <form
      className="py-2"
      action={(formData) =>
        startTransition(async () => {
          const result = await rename(item.id, String(formData.get("name") ?? ""));
          if (result.ok) onDone(true);
          else setProblem(problemText(result.reason, text));
        })
      }
    >
      <label htmlFor={`rename-${item.id}`} className="sr-only">{fill(text.editName, { name: item.name })}</label>
      <div className="flex gap-2">
        <input id={`rename-${item.id}`} name="name" defaultValue={item.name} maxLength={60} required autoFocus aria-invalid={problem ? true : undefined} className={`${field} aria-invalid:border-danger`} />
        <button type="submit" disabled={pending} className="h-11 shrink-0 rounded-control bg-green px-4 text-body-sm font-semibold text-white hover:bg-green-hover disabled:opacity-70">
          {pending ? text.saving : text.save}
        </button>
        <button type="button" onClick={() => onDone(false)} aria-label={text.cancel} className="flex size-11 shrink-0 items-center justify-center rounded-control text-text-muted hover:bg-surface-muted">
          <X size={18} strokeWidth={1.9} aria-hidden="true" />
        </button>
      </div>
      {problem && <p role="alert" className="mt-1.5 text-caption text-danger">{problem}</p>}
    </form>
  );
}
