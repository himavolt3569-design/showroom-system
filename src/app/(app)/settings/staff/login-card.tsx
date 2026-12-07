"use client";

import { CircleAlert, KeyRound, LockOpen, Power, PowerOff, ShieldCheck } from "lucide-react";
import { useRef, useState, useTransition } from "react";
import { fill, type Messages } from "@/lib/i18n";
import type { Handover, StaffMember } from "@/lib/staff";
import { resetStaffPassword, setLoginOn, unlockStaff, type LoginActionResult } from "./actions";
import { HandoverCard } from "./handover-card";
import { dangerButton, primaryButton, secondaryButton } from "./staff-ui";

type Props = { member: StaffMember; isMe: boolean; offDate: string | null; text: Messages["staff"] };
type Confirm = "off" | "on" | "reset";

/** The login side of a staff member: on/off, unlock and reset password. */
export function LoginCard({ member, isMe, offDate, text }: Props) {
  const [pending, startTransition] = useTransition();
  const [handover, setHandover] = useState<Handover | null>(null);
  const [message, setMessage] = useState<{ good: boolean; text: string } | null>(null);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const protectedLogin = isMe || member.role === "super_admin";

  function ask(what: Confirm) {
    setConfirm(what);
    dialog.current?.showModal();
  }

  function run(work: () => Promise<LoginActionResult>, done?: string) {
    setMessage(null);
    startTransition(async () => {
      const result = await work();
      dialog.current?.close();
      if (!result.ok) {
        setMessage({ good: false, text: text.failed });
        return;
      }
      if (result.handover) setHandover(result.handover);
      if (done) setMessage({ good: true, text: done });
    });
  }

  const status = !member.isActive
    ? fill(text.statusOff, { date: offDate ?? "" })
    : member.locked
      ? text.statusLocked
      : member.mustChangePassword
        ? text.statusFirstLogin
        : text.statusOn;

  const dialogText: Record<Confirm, { title: string; body: string; button: string }> = {
    off: { title: fill(text.switchOffTitle, { name: member.fullName }), body: text.switchOffText, button: text.switchOff },
    on: { title: fill(text.switchOnTitle, { name: member.fullName }), body: text.switchOnText, button: text.switchOn },
    reset: { title: text.resetPassword, body: text.resetText, button: text.resetPassword },
  };

  return (
    <>
      {handover && (
        <div className="lg:order-first lg:col-span-2">
          <HandoverCard handover={handover} text={text} title={text.resetTitle} />
        </div>
      )}

      <section className="rounded-card bg-surface p-5 shadow-card md:p-6">
        <h2 className="flex items-center gap-2 text-heading">
          <ShieldCheck size={22} strokeWidth={1.9} aria-hidden="true" className="text-green" />
          {text.loginTitle}
        </h2>
        <p className="mt-2 text-body-sm text-text-muted">{status}</p>

        {protectedLogin ? (
          <p className="mt-3 text-body-sm">{text.superAdminNote}</p>
        ) : (
          <div className="mt-4 flex flex-col gap-3">
            {member.locked && member.isActive && (
              <button type="button" disabled={pending} onClick={() => run(() => unlockStaff(member.id), text.unlocked)} className={primaryButton}>
                <LockOpen size={18} strokeWidth={1.9} aria-hidden="true" />
                {text.unlock}
              </button>
            )}
            <button type="button" disabled={pending} onClick={() => ask("reset")} className={secondaryButton}>
              <KeyRound size={18} strokeWidth={1.9} aria-hidden="true" />
              {text.resetPassword}
            </button>
            {member.isActive ? (
              <button type="button" disabled={pending} onClick={() => ask("off")} className={dangerButton}>
                <PowerOff size={18} strokeWidth={1.9} aria-hidden="true" />
                {text.switchOff}
              </button>
            ) : (
              <button type="button" disabled={pending} onClick={() => ask("on")} className={primaryButton}>
                <Power size={18} strokeWidth={1.9} aria-hidden="true" />
                {text.switchOn}
              </button>
            )}
          </div>
        )}

        {message && (
          <p role={message.good ? "status" : "alert"} className={`mt-3 flex gap-2 text-body-sm ${message.good ? "text-good" : "text-danger"}`}>
            {!message.good && <CircleAlert size={18} strokeWidth={1.9} aria-hidden="true" className="mt-px shrink-0" />}
            {message.text}
          </p>
        )}
      </section>

      {/* "Are you sure?" (DESIGN-SYSTEM.md: filled red only inside this dialog). */}
      <dialog
        ref={dialog}
        onClose={() => setConfirm(null)}
        aria-labelledby="login-confirm-title"
        className="m-auto w-[min(26rem,calc(100vw-2rem))] rounded-card bg-surface p-6 text-charcoal shadow-sheet backdrop:bg-charcoal/40"
      >
        {confirm && (
          <>
            <h2 id="login-confirm-title" className="text-heading">{dialogText[confirm].title}</h2>
            <p className="mt-2 text-body-sm text-text-muted">{dialogText[confirm].body}</p>
            <div className="mt-5 flex flex-wrap justify-end gap-3">
              <button type="button" onClick={() => dialog.current?.close()} className={secondaryButton}>{text.cancel}</button>
              <button
                type="button"
                disabled={pending}
                onClick={() =>
                  confirm === "reset"
                    ? run(() => resetStaffPassword(member.id))
                    : run(() => setLoginOn(member.id, confirm === "on"))
                }
                className={
                  confirm === "off"
                    ? "inline-flex h-12 items-center justify-center rounded-control bg-danger px-5 text-body font-semibold text-white hover:brightness-95 disabled:cursor-wait disabled:opacity-70 md:h-10"
                    : primaryButton
                }
              >
                {dialogText[confirm].button}
              </button>
            </div>
          </>
        )}
      </dialog>
    </>
  );
}
