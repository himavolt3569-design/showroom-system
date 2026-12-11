import type { Metadata } from "next";
import Image from "next/image";
import { Suspense } from "react";
import { safeNext } from "@/lib/auth-rules";
import { messagesFor } from "@/lib/i18n";
import { getLang } from "@/lib/i18n-server";
import pkg from "../../../package.json";
import { LoginForm, type LoginReason } from "./login-form";

/** The tab title, in the language picked on this device (the cookie). */
export async function generateMetadata(): Promise<Metadata> {
  return { title: messagesFor(await getLang()).login.tabTitle };
}

/**
 * The login screen from the approved brand board (the AURA phone login, in
 * PasalPal green): mountains, the app icon, the wordmark, the tagline and an
 * orange Login button. "Create Account" is left out (no public sign-up), and
 * "Login with Phone & PIN" comes with agents and shops in Phase 2.
 */
export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <main className="flex min-h-dvh flex-col items-center bg-green px-4 pt-[max(3rem,10dvh)] pb-5 text-center text-white [&_:focus-visible]:outline-white">
      <div className="relative flex flex-col items-center">
        <Mountains />
        <Image
          src="/brand/app-icon.webp"
          alt=""
          width={108}
          height={96}
          priority
          className="relative rounded-[24px] shadow-[0_0_0_2px_rgb(255_255_255/0.2)]"
        />
        <p className="relative mt-4 text-[50px] leading-[1.1] font-bold tracking-[-0.02em]" aria-hidden="true">
          <span className="text-white">pasal</span>
          <span className="text-tangerine">pal</span>
        </p>
      </div>

      {/* The tagline and form follow the chosen language, which is read from the request. */}
      <Suspense fallback={<div className="h-96" />}>
        <LoginContent searchParams={searchParams} />
      </Suspense>

      <p className="mt-auto pt-8 text-label text-on-green-muted">v{pkg.version}</p>
    </main>
  );
}

async function LoginContent({ searchParams }: Pick<PageProps<"/login">, "searchParams">) {
  const lang = await getLang();
  const { next, reason } = await searchParams;
  const { login, shell } = messagesFor(lang);

  return (
    <div lang={lang} className="flex w-full max-w-80 flex-col items-center">
      <h1 className="sr-only">{login.title}</h1>
      <p className="relative mt-2 max-w-44 text-[17px] leading-[23px] font-medium text-balance">{shell.tagline}</p>
      <div className="mt-10 w-full">
        <LoginForm text={login} next={safeNext(next)} reason={loginReason(reason)} />
      </div>
    </div>
  );
}

function loginReason(value: string | string[] | undefined): LoginReason {
  return value === "off" || value === "qr" ? value : null;
}

/** The mountains and temples behind the logo, from the brand board. */
function Mountains() {
  return (
    <svg
      viewBox="0 0 410 140"
      width="380"
      height="130"
      aria-hidden="true"
      className="pointer-events-none absolute top-14 left-1/2 max-w-[100vw] -translate-x-1/2 opacity-90"
    >
      <polygon points="0,140 0,92 34,70 62,84 104,38 136,62 172,16 206,52 248,30 286,66 326,40 366,76 410,56 410,140" fill="rgb(255 255 255 / 0.1)" />
      <polygon points="0,140 0,112 60,96 120,108 190,90 260,104 330,92 410,106 410,140" fill="rgb(255 255 255 / 0.1)" />
      <g fill="rgb(255 255 255 / 0.22)">
        <polygon points="44,100 70,100 57,90" />
        <rect x="50" y="100" width="14" height="8" />
        <polygon points="40,110 74,110 57,98" />
        <rect x="47" y="110" width="20" height="12" />
        <polygon points="336,98 362,98 349,88" />
        <rect x="342" y="98" width="14" height="8" />
        <polygon points="332,108 366,108 349,96" />
        <rect x="339" y="108" width="20" height="14" />
      </g>
    </svg>
  );
}
