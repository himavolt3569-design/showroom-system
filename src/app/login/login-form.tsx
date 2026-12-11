"use client";

import { CircleAlert, Eye, EyeOff } from "lucide-react";
import { useActionState, useState } from "react";
import type { Messages } from "@/lib/i18n";
import { login, type LoginState } from "./actions";
import { Turnstile } from "./turnstile";
import { TURNSTILE_SITE_KEY } from "./turnstile-config";

/** Why the login page was opened, when it wasn't a plain visit (switched off, or an old QR code). */
export type LoginReason = "off" | "qr" | null;

type Props = { text: Messages["login"]; next: string; reason: LoginReason };

const field = "h-12 w-full rounded-control bg-white px-4 text-body text-charcoal placeholder:text-text-muted";

/** Email, password and the orange Login button. There is no sign-up link (spec: no public sign-up). */
export function LoginForm({ text, next, reason }: Props) {
  const [state, formAction, pending] = useActionState(login, { status: "idle" } as LoginState);
  const [showPassword, setShowPassword] = useState(false);
  // The Turnstile check (turnstile.tsx); off while no site key is set.
  const checkOn = TURNSTILE_SITE_KEY !== "";
  const [checked, setChecked] = useState(false);
  // The reason note shows until the first try.
  const problem = state.status === "idle" && reason ? text[reason === "off" ? "switchedOff" : "qrExpired"] : messageFor(state, text);

  return (
    <form action={formAction} className="flex w-full flex-col gap-3 text-left">
      <input type="hidden" name="next" value={next} />

      <div className="flex flex-col gap-1.5">
        <label htmlFor="login-email" className="text-label text-white">{text.email}</label>
        <input
          id="login-email"
          name="email"
          type="email"
          inputMode="email"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          required
          defaultValue={state.email}
          aria-invalid={problem ? true : undefined}
          aria-describedby={problem ? "login-problem" : undefined}
          className={field}
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor="login-password" className="text-label text-white">{text.password}</label>
        <div className="relative">
          <input
            id="login-password"
            name="password"
            type={showPassword ? "text" : "password"}
            autoComplete="current-password"
            required
            aria-invalid={problem ? true : undefined}
            aria-describedby={problem ? "login-problem" : undefined}
            className={`${field} pr-13`}
          />
          <button
            type="button"
            onClick={() => setShowPassword(!showPassword)}
            aria-label={text.showPassword}
            aria-pressed={showPassword}
            className="absolute inset-y-0 right-0 flex w-12 items-center justify-center rounded-r-control text-text-muted hover:text-charcoal focus-visible:outline-offset-[-4px] focus-visible:outline-green!"
          >
            {showPassword ? <EyeOff size={20} strokeWidth={1.9} aria-hidden="true" /> : <Eye size={20} strokeWidth={1.9} aria-hidden="true" />}
          </button>
        </div>
      </div>

      {checkOn && <Turnstile attempt={state} onToken={(token) => setChecked(token !== null)} />}

      {problem && (
        <p id="login-problem" role="alert" className="flex gap-2.5 rounded-control bg-white px-4 py-3 text-body-sm text-danger">
          <CircleAlert size={20} strokeWidth={1.9} aria-hidden="true" className="mt-px shrink-0" />
          <span>{problem}</span>
        </p>
      )}

      <button
        type="submit"
        disabled={pending || (checkOn && !checked)}
        className="mt-3 h-12 w-full rounded-full bg-tangerine text-body font-bold text-charcoal transition-[filter] duration-150 hover:brightness-95 disabled:cursor-wait disabled:opacity-80"
      >
        {pending ? text.submitting : text.submit}
      </button>

      <p className="mt-1 text-center text-body-sm text-on-green-muted">{text.forgot}</p>
    </form>
  );
}

function messageFor(state: LoginState, text: Messages["login"]): string | null {
  switch (state.status) {
    case "idle":
      return null;
    case "missing":
      return text.missing;
    case "wrong":
      return `${text.wrong} ${state.triesLeft === 1 ? text.oneTryLeft : text.triesLeft.replace("{count}", String(state.triesLeft))}`;
    case "locked":
      return state.minutesLeft ? text.lockedWait.replace("{minutes}", String(state.minutesLeft)) : text.locked;
    case "off":
      return text.switchedOff;
    case "failed":
      return text.failed;
    case "captcha":
      return text.captcha;
  }
}
