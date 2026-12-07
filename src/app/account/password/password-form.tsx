"use client";

import { CircleAlert } from "lucide-react";
import { useActionState, useState } from "react";
import type { Messages } from "@/lib/i18n";
import { choosePassword, type PasswordState } from "./actions";

const field = "h-12 w-full rounded-control bg-white px-4 text-body text-charcoal";

export function PasswordForm({ text }: { text: Messages["password"] }) {
  const [state, formAction, pending] = useActionState(choosePassword, { status: "idle" } as PasswordState);
  const [show, setShow] = useState(false);
  const problem = state.status === "idle" ? null : text[state.status];

  return (
    <form action={formAction} className="flex w-full flex-col gap-3 text-left">
      {/* Lets password managers save the new password under the right login. */}
      <div className="flex flex-col gap-1.5">
        <label htmlFor="new-password" className="text-label text-white">{text.newPassword}</label>
        <input
          id="new-password"
          name="password"
          type={show ? "text" : "password"}
          autoComplete="new-password"
          minLength={10}
          required
          aria-invalid={problem ? true : undefined}
          aria-describedby={problem ? "password-problem" : undefined}
          className={field}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="repeat-password" className="text-label text-white">{text.repeat}</label>
        <input
          id="repeat-password"
          name="repeat"
          type={show ? "text" : "password"}
          autoComplete="new-password"
          required
          aria-invalid={problem ? true : undefined}
          className={field}
        />
      </div>
      <label className="flex items-center gap-2 text-body-sm text-white">
        <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} className="size-4.5 accent-tangerine" />
        {text.show}
      </label>

      {problem && (
        <p id="password-problem" role="alert" className="flex gap-2.5 rounded-control bg-white px-4 py-3 text-body-sm text-danger">
          <CircleAlert size={20} strokeWidth={1.9} aria-hidden="true" className="mt-px shrink-0" />
          <span>{problem}</span>
        </p>
      )}

      <button
        type="submit"
        disabled={pending}
        className="mt-3 h-12 w-full rounded-full bg-tangerine text-body font-bold text-charcoal transition-[filter] duration-150 hover:brightness-95 disabled:cursor-wait disabled:opacity-80"
      >
        {pending ? text.submitting : text.submit}
      </button>
    </form>
  );
}
