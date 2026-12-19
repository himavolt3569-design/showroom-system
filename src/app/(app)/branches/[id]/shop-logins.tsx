"use client";

import { CircleAlert, KeyRound, Power, PowerOff, UserPlus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useActionState, useId, useState, useTransition } from "react";
import { fill, type Messages } from "@/lib/i18n";
import type { ShopLogin } from "@/lib/logins";
import type { Handover } from "@/lib/staff";
import { HandoverCard } from "../../settings/staff/handover-card";
import { dangerButton, primaryButton, secondaryButton } from "../../settings/staff/staff-ui";
import { createShopLogin, resetShopLoginPassword, setShopLoginOn, type ShopLoginProblem, type ShopLoginState } from "./login-actions";

type Text = Messages["shopLogins"];
type Ask = { id: string; what: "off" | "on" | "reset" };

const input =
  "h-12 w-full rounded-control border border-input-border bg-surface px-4 text-body text-charcoal aria-invalid:border-danger md:h-11";

/**
 * An external shop's logins (T57), Super Admin only: add one (name + email →
 * temporary password and QR, as on Settings → Staff), reset a password, switch
 * one off or on. Every button asks once more before it acts.
 */
export function ShopLogins({ shopId, shopOn, logins, text, staffText }: {
  shopId: string;
  shopOn: boolean;
  logins: ShopLogin[];
  text: Text;
  staffText: Messages["staff"];
}) {
  const [round, setRound] = useState(0);
  const [handover, setHandover] = useState<Handover | null>(null);
  const [ask, setAsk] = useState<Ask | null>(null);
  const [failed, setFailed] = useState(false);
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  function run(work: () => Promise<{ ok: boolean; handover?: Handover }>) {
    setFailed(false);
    startTransition(async () => {
      const result = await work();
      setAsk(null);
      if (!result.ok) setFailed(true);
      else if (result.handover) setHandover(result.handover);
      router.refresh();
    });
  }

  const status = (l: ShopLogin) => (!l.isActive ? text.statusOff : l.mustChangePassword ? text.statusFirst : text.statusOn);

  if (handover) {
    return (
      <HandoverCard handover={handover} text={staffText} title={text.handoverTitle}>
        <button type="button" onClick={() => { setHandover(null); router.refresh(); }} className={primaryButton}>{staffText.done}</button>
      </HandoverCard>
    );
  }

  return (
    <section aria-labelledby="shop-logins" className="rounded-card bg-surface p-4 shadow-card md:p-5">
      <h2 id="shop-logins" className="flex items-center gap-2 text-heading">
        <KeyRound size={20} strokeWidth={1.9} aria-hidden="true" className="text-green" />
        {text.title}
      </h2>
      <p className="mt-1 text-caption text-text-muted">{text.note}</p>

      {logins.length === 0 ? (
        <p className="mt-3 text-body-sm text-text-muted">{text.none}</p>
      ) : (
        <ul className="mt-3 divide-y divide-divider">
          {logins.map((l) => (
            <li key={l.id} className="py-3">
              <p className="text-body font-medium break-words">{l.fullName}</p>
              <p className="text-body-sm break-all text-text-muted">{l.email}</p>
              <p className={`text-caption ${l.isActive ? "text-good" : "text-danger"}`}>{status(l)}</p>
              {ask?.id === l.id ? (
                <div className="mt-2 rounded-control bg-surface-muted p-3">
                  <p className="text-body-sm">{fill(text.ask[ask.what], { name: l.fullName })}</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => run(() => (ask.what === "reset" ? resetShopLoginPassword(l.id) : setShopLoginOn(l.id, ask.what === "on")))}
                      className={ask.what === "off" ? dangerButton : primaryButton}
                    >
                      {text.yes[ask.what]}
                    </button>
                    <button type="button" onClick={() => setAsk(null)} className={secondaryButton}>{staffText.cancel}</button>
                  </div>
                </div>
              ) : (
                <div className="mt-2 flex flex-wrap gap-2">
                  <button type="button" disabled={pending} onClick={() => setAsk({ id: l.id, what: "reset" })} className={secondaryButton}>
                    <KeyRound size={16} strokeWidth={1.9} aria-hidden="true" />
                    {staffText.resetPassword}
                  </button>
                  {l.isActive ? (
                    <button type="button" disabled={pending} onClick={() => setAsk({ id: l.id, what: "off" })} className={dangerButton}>
                      <PowerOff size={16} strokeWidth={1.9} aria-hidden="true" />
                      {staffText.switchOff}
                    </button>
                  ) : (
                    <button type="button" disabled={pending} onClick={() => setAsk({ id: l.id, what: "on" })} className={secondaryButton}>
                      <Power size={16} strokeWidth={1.9} aria-hidden="true" />
                      {staffText.switchOn}
                    </button>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {failed && <Problem text={staffText.failed} />}

      {shopOn ? (
        <AddLogin key={round} shopId={shopId} text={text} onCreated={(h) => { setHandover(h); setRound((r) => r + 1); }} />
      ) : (
        <p className="mt-3 text-body-sm text-text-muted">{text.shopOff}</p>
      )}
    </section>
  );
}

function AddLogin({ shopId, text, onCreated }: { shopId: string; text: Text; onCreated: (h: Handover) => void }) {
  const [state, action, pending] = useActionState(
    async (previous: ShopLoginState, formData: FormData) => {
      const next = await createShopLogin(shopId, previous, formData);
      if (next.status === "created") onCreated(next.handover);
      return next;
    },
    { status: "idle" } as ShopLoginState,
  );
  const id = useId();
  const problems = state.status === "invalid" ? state.problems : [];
  const shown = state.status === "invalid" ? state.values : undefined;
  const has = (p: ShopLoginProblem) => problems.includes(p);

  return (
    <form action={action} noValidate className="mt-4 flex flex-col gap-3 border-t border-divider pt-4">
      <h3 className="text-label font-semibold">{text.addTitle}</h3>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-name`} className="text-label">{text.name}</label>
        <input id={`${id}-name`} name="fullName" autoComplete="off" required maxLength={100} defaultValue={shown?.fullName} aria-invalid={has("badName") || undefined} className={input} />
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-email`} className="text-label">{text.email}</label>
        <input
          id={`${id}-email`} name="email" type="email" inputMode="email" autoComplete="off" autoCapitalize="none" spellCheck={false} required
          defaultValue={shown?.email} aria-invalid={has("badEmail") || has("emailTaken") || undefined} className={input}
        />
      </div>
      {problems.map((p) => <Problem key={p} text={text.problems[p]} />)}
      <button type="submit" disabled={pending} className={`${primaryButton} self-start`}>
        <UserPlus size={18} strokeWidth={1.9} aria-hidden="true" />
        {pending ? text.adding : text.add}
      </button>
    </form>
  );
}

function Problem({ text }: { text: string }) {
  return (
    <p role="alert" className="flex gap-2 text-body-sm text-danger">
      <CircleAlert size={18} strokeWidth={1.9} aria-hidden="true" className="mt-px shrink-0" />
      {text}
    </p>
  );
}
