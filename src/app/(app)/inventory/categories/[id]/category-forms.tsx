"use client";

import { Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { fill, type Messages } from "@/lib/i18n";
import { dangerButton } from "../../../settings/staff/staff-ui";
import { deleteCategory, renameCategory, setCategoryTile } from "../actions";
import { ConfirmDialog, Note, problemText } from "../catalog-ui";

// The category's own settings (T8): name, big tile, delete.

type Text = Messages["catalog"];

export function CategorySettings({ id, name, isMain, subCount, text }: { id: string; name: string; isMain: boolean; subCount: number; text: Text }) {
  const router = useRouter();
  const [note, setNote] = useState<{ good: boolean; text: string } | null>(null);
  const [tile, setTile] = useState(isMain);
  const [pending, startTransition] = useTransition();
  const dialog = useRef<HTMLDialogElement>(null);

  function rename(formData: FormData) {
    startTransition(async () => {
      const result = await renameCategory(id, String(formData.get("name") ?? ""));
      setNote(result.ok ? { good: true, text: text.saved } : { good: false, text: problemText(result.reason, text) });
      if (result.ok) router.refresh();
    });
  }

  function flipTile(on: boolean) {
    setTile(on);
    startTransition(async () => {
      const result = await setCategoryTile(id, on);
      if (!result.ok) {
        setTile(!on);
        setNote({ good: false, text: problemText(result.reason, text) });
      }
    });
  }

  function remove() {
    startTransition(async () => {
      const result = await deleteCategory(id);
      dialog.current?.close();
      if (result.ok) router.push("/inventory/categories");
      else setNote({ good: false, text: problemText(result.reason, text) });
    });
  }

  return (
    <>
      <form action={rename} className="max-w-md">
        <label htmlFor="category-name" className="text-label">{text.name}</label>
        <div className="mt-1 flex gap-2">
          <input
            id="category-name"
            name="name"
            defaultValue={name}
            maxLength={60}
            required
            className="h-11 min-w-0 flex-1 rounded-control border border-input-border bg-surface px-3 text-body-sm"
          />
          <button
            type="submit"
            disabled={pending}
            className="h-11 shrink-0 rounded-control border border-green px-4 text-body-sm font-semibold text-green hover:bg-green-tint disabled:cursor-wait disabled:opacity-70"
          >
            {text.rename}
          </button>
        </div>
      </form>

      <label className="mt-5 flex max-w-md cursor-pointer items-start gap-3">
        <input
          type="checkbox"
          role="switch"
          checked={tile}
          onChange={(event) => flipTile(event.target.checked)}
          className="peer sr-only"
        />
        <span
          aria-hidden="true"
          className={`mt-0.5 flex h-6 w-11 shrink-0 items-center rounded-full p-0.5 transition-colors peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-green ${tile ? "bg-green" : "bg-chart-grey"}`}
        >
          <span className={`size-5 rounded-full bg-white shadow-card transition-transform ${tile ? "translate-x-5" : ""}`} />
        </span>
        <span>
          <span className="block text-body-sm font-medium">{text.tile}</span>
          <span className="block text-caption text-text-muted">{text.tileText}</span>
        </span>
      </label>

      <Note note={note} />

      <div className="mt-5 border-t border-divider pt-4">
        {subCount > 0 ? (
          <p className="text-caption text-text-muted">{text.categoryInUse}</p>
        ) : (
          <button type="button" onClick={() => dialog.current?.showModal()} disabled={pending} className={dangerButton}>
            <Trash2 size={18} strokeWidth={1.9} aria-hidden="true" />
            {text.deleteCategory}
          </button>
        )}
      </div>

      <ConfirmDialog
        dialog={dialog}
        title={fill(text.deleteTitle, { name })}
        body={text.deleteText}
        confirm={text.delete}
        cancel={text.cancel}
        pending={pending}
        onConfirm={remove}
      />
    </>
  );
}
