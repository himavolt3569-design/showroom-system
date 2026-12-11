"use client";

import { useEffect, useRef } from "react";
import { TURNSTILE_SITE_KEY } from "./turnstile-config";

/**
 * Cloudflare Turnstile, the "are you a person" check on the login page (audit
 * finding 2, 2026-12-11). Supabase Auth refuses a password login without a
 * passed check once CAPTCHA protection is on (Supabase → Authentication →
 * Attack Protection), so guessing passwords straight against Supabase, past
 * our 5-tries lock, stops working. The site key is in turnstile-config.ts.
 */

const SCRIPT = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=pasalpalTurnstileReady";

type TurnstileApi = {
  render: (container: HTMLElement, params: Record<string, unknown>) => string;
  reset: (id: string) => void;
  remove: (id: string) => void;
};
type TurnstileWindow = Window & { turnstile?: TurnstileApi; pasalpalTurnstileReady?: () => void };

let loading: Promise<TurnstileApi> | null = null;

/** Loads Cloudflare's script once, straight from Cloudflare (they ask not to copy or cache it). */
function loadTurnstile(): Promise<TurnstileApi> {
  const w = window as TurnstileWindow;
  if (w.turnstile) return Promise.resolve(w.turnstile);
  loading ??= new Promise((resolve, reject) => {
    w.pasalpalTurnstileReady = () => resolve(w.turnstile!);
    const script = document.createElement("script");
    script.src = SCRIPT;
    script.async = true;
    script.onerror = () => {
      loading = null;
      reject(new Error("Turnstile didn't load"));
    };
    document.head.appendChild(script);
  });
  return loading;
}

type Props = {
  /** Changes after every try: a token works once, so the check starts again. */
  attempt: unknown;
  /** Called with the token, or null when it expires or fails. */
  onToken: (token: string | null) => void;
};

/** The check box, inside the login form; it adds the hidden token field to the form itself. */
export function Turnstile({ attempt, onToken }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const widget = useRef<string | null>(null);
  const tokenCallback = useRef(onToken);
  useEffect(() => {
    tokenCallback.current = onToken;
  });

  useEffect(() => {
    let gone = false;
    loadTurnstile()
      .then((api) => {
        if (gone || !box.current) return;
        widget.current = api.render(box.current, {
          sitekey: TURNSTILE_SITE_KEY,
          size: "flexible",
          theme: "light",
          callback: (token: string) => tokenCallback.current(token),
          "expired-callback": () => tokenCallback.current(null),
          "error-callback": () => tokenCallback.current(null),
        });
      })
      .catch(() => tokenCallback.current(null));
    return () => {
      gone = true;
      const w = window as TurnstileWindow;
      if (widget.current && w.turnstile) w.turnstile.remove(widget.current);
      widget.current = null;
    };
  }, []);

  // After each try the old token is spent: ask for a new one.
  useEffect(() => {
    const w = window as TurnstileWindow;
    if (widget.current && w.turnstile) {
      tokenCallback.current(null);
      w.turnstile.reset(widget.current);
    }
  }, [attempt]);

  return <div ref={box} className="min-h-[65px] w-full" />;
}
