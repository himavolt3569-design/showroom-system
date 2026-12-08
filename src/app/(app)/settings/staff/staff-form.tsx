"use client";

import { Camera, CircleAlert, CircleCheck } from "lucide-react";
import Link from "next/link";
import { useActionState, useId, useRef, useState } from "react";
import type { Messages } from "@/lib/i18n";
import { HandoverCard } from "./handover-card";
import type { FormProblem, StaffFormState } from "./actions";
import { primaryButton, secondaryButton } from "./staff-ui";

type Values = { fullName: string; email: string; phone: string | null; roleId: string | null };
type Action = (previous: StaffFormState, formData: FormData) => Promise<StaffFormState>;
type Props = {
  mode: "new" | "edit";
  action: Action;
  values?: Values;
  photoUrl?: string | null;
  /** The roles to pick from; leave out for a Super Admin, who has no role. */
  roles?: { id: string; name: string }[];
  text: Messages["staff"];
};

const input =
  "h-12 w-full rounded-control border border-input-border bg-surface px-4 text-body text-charcoal aria-invalid:border-danger md:h-11";

/** The add and edit staff form. After adding, it shows the temporary password and QR code instead. */
export function StaffForm(props: Props) {
  // "Add another" starts a fresh, empty form.
  const [round, setRound] = useState(0);
  return <StaffFormRound key={round} {...props} onAnother={() => setRound((r) => r + 1)} />;
}

function StaffFormRound({ mode, action, values, photoUrl, roles, text, onAnother }: Props & { onAnother: () => void }) {
  const [state, formAction, pending] = useActionState(action, { status: "idle" } as StaffFormState);
  const id = useId();

  if (state.status === "created") {
    return (
      <HandoverCard handover={state.handover} text={text} title={text.createdTitle}>
        <Link href="/settings/staff" className={primaryButton}>{text.done}</Link>
        <button type="button" onClick={onAnother} className={secondaryButton}>{text.addAnother}</button>
      </HandoverCard>
    );
  }

  const shown = state.status === "invalid" ? state.values : values;
  const problems = state.status === "invalid" ? state.problems : [];
  const has = (p: FormProblem) => problems.includes(p);
  const field = (name: string) => `${id}-${name}`;

  return (
    <form action={formAction} noValidate className="rounded-card bg-surface p-5 shadow-card md:p-6">
      <h2 className="text-heading">{text.detailsTitle}</h2>

      <div className="mt-4 flex flex-col gap-5 md:flex-row-reverse md:items-start md:gap-8">
        <PhotoPicker text={text} photoUrl={photoUrl ?? null} invalid={has("badPhoto")} />

        <div className="flex flex-1 flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <label htmlFor={field("name")} className="text-label">{text.fullName}</label>
            <input
              id={field("name")}
              name="fullName"
              autoComplete="off"
              required
              maxLength={100}
              defaultValue={shown?.fullName}
              aria-invalid={has("badName") || undefined}
              className={input}
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor={field("email")} className="text-label">{text.email}</label>
            <input
              id={field("email")}
              name="email"
              type="email"
              inputMode="email"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              required
              defaultValue={shown?.email}
              aria-invalid={has("badEmail") || has("emailTaken") || undefined}
              className={input}
            />
          </div>

          {roles && (
            <div className="flex flex-col gap-1.5">
              <label htmlFor={field("role")} className="text-label">{text.role}</label>
              <select
                id={field("role")}
                name="roleId"
                required
                defaultValue={shown?.roleId ?? ""}
                aria-invalid={has("badRole") || undefined}
                className={`${input} appearance-auto`}
              >
                <option value="" disabled>{text.pickRole}</option>
                {roles.map((role) => (
                  <option key={role.id} value={role.id}>{role.name}</option>
                ))}
              </select>
            </div>
          )}

          <div className="flex flex-col gap-1.5">
            <label htmlFor={field("phone")} className="text-label">
              {text.phone} <span className="font-normal text-text-muted">({text.optional})</span>
            </label>
            <input
              id={field("phone")}
              name="phone"
              type="tel"
              inputMode="tel"
              autoComplete="off"
              defaultValue={shown?.phone ?? ""}
              aria-invalid={has("badPhone") || undefined}
              className={input}
            />
          </div>
        </div>
      </div>

      {problems.length > 0 && (
        <div role="alert" className="mt-4 flex gap-2.5 rounded-control bg-danger-bg px-4 py-3 text-body-sm text-danger">
          <CircleAlert size={20} strokeWidth={1.9} aria-hidden="true" className="mt-px shrink-0" />
          <ul>{problems.map((p) => <li key={p}>{text[p]}</li>)}</ul>
        </div>
      )}
      {state.status === "saved" && (
        <p role="status" className="mt-4 flex items-center gap-2 text-body-sm text-good">
          <CircleCheck size={18} strokeWidth={2} aria-hidden="true" />
          {text.saved}
        </p>
      )}

      <div className="mt-5 flex flex-wrap gap-3">
        <button type="submit" disabled={pending} className={primaryButton}>
          {mode === "new" ? (pending ? text.creating : text.create) : pending ? text.saving : text.save}
        </button>
        <Link href="/settings/staff" className={secondaryButton}>{text.cancel}</Link>
      </div>
    </form>
  );
}

const PHOTO_SIZE = 320;

/**
 * Picks a photo and makes it small (a 320px square WebP) before it is sent, so
 * it uploads fast on a slow connection and fits the 500 KB limit.
 */
function PhotoPicker({ text, photoUrl, invalid }: { text: Messages["staff"]; photoUrl: string | null; invalid: boolean }) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(photoUrl);
  const inputId = useId();

  async function onPick(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const small = await shrink(file);
      const list = new DataTransfer();
      list.items.add(small);
      event.target.files = list.files;
      setPreview(URL.createObjectURL(small));
    } catch {
      // Couldn't read it as an image: send it as it is and let the server say no.
      setPreview(null);
    }
  }

  return (
    <div className="flex items-center gap-4 md:w-40 md:flex-col md:text-center">
      {preview ? (
        // A local preview (blob:) or a signed link: not for next/image.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={preview} alt="" className="size-24 rounded-full bg-surface-muted object-cover" />
      ) : (
        <span aria-hidden="true" className="flex size-24 items-center justify-center rounded-full bg-green-tint text-green">
          <Camera size={32} strokeWidth={1.7} />
        </span>
      )}
      <div>
        <label
          htmlFor={inputId}
          className={`inline-flex h-10 cursor-pointer items-center rounded-control px-3 text-body-sm font-semibold text-green hover:bg-green-tint has-focus-visible:outline-2 has-focus-visible:outline-green ${invalid ? "text-danger" : ""}`}
        >
          {preview ? text.photoChange : text.photoAdd}
          <input
            ref={fileInput}
            id={inputId}
            name="photo"
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={onPick}
            className="sr-only"
          />
        </label>
        <p className="text-caption text-text-muted">{text.photoHint}</p>
      </div>
    </div>
  );
}

async function shrink(file: File): Promise<File> {
  const bitmap = await createImageBitmap(file);
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = PHOTO_SIZE;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("no canvas");
  // Centre square, so faces stay in the middle of the round photo.
  context.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, PHOTO_SIZE, PHOTO_SIZE);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", 0.85));
  if (!blob) throw new Error("no blob");
  // Older Safari makes PNG when it can't make WebP; keep whatever it made.
  return new File([blob], blob.type === "image/webp" ? "photo.webp" : "photo.png", { type: blob.type });
}
