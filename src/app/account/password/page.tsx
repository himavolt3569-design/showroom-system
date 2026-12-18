import type { Metadata } from "next";
import Image from "next/image";
import { Suspense } from "react";
import { getUserForPasswordChange } from "@/lib/auth";
import { fill, messagesFor } from "@/lib/i18n";
import { getLang } from "@/lib/i18n-server";
import { PasswordForm } from "./password-form";
import { Title } from "@/components/visual";

/** The tab title, in the language picked on this device (the cookie). */
export async function generateMetadata(): Promise<Metadata> {
  return { title: messagesFor(await getLang()).password.tabTitle };
}

/**
 * Choose your own password (T5). New staff land here at first login, by
 * password or by the QR code; so does anyone whose password Super Admin reset.
 * In the login page's look, outside the app shell.
 */
export default function ChoosePasswordPage() {
  return (
    <main className="flex min-h-dvh flex-col items-center bg-green px-4 pt-[max(3rem,10dvh)] pb-8 text-center text-white [&_:focus-visible]:outline-white">
      <Image src="/brand/app-icon.webp" alt="" width={72} height={64} priority className="rounded-[18px]" />
      <Suspense fallback={<div className="h-96" />}>
        <PasswordContent />
      </Suspense>
    </main>
  );
}

async function PasswordContent() {
  const [me, lang] = await Promise.all([getUserForPasswordChange(), getLang()]);
  const { password: text } = messagesFor(lang);

  return (
    <div lang={lang} className="mt-5 flex w-full max-w-80 flex-col items-center">
      <p className="text-heading">{fill(text.hello, { name: me.name })}</p>
      <Title path="/settings" className="mt-1 text-title">{text.title}</Title>
      <p className="mt-2 text-body-sm text-on-green-muted">{text.text}</p>
      <div className="mt-8 w-full">
        <PasswordForm text={text} />
      </div>
    </div>
  );
}
