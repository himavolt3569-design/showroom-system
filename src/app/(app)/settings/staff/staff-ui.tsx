import { ArrowLeft, CircleCheck, CircleOff, Clock, Lock, ShieldAlert } from "lucide-react";
import Link from "next/link";
import type { Messages } from "@/lib/i18n";
import type { StaffMember } from "@/lib/staff";

// Small pieces shared by the Staff list and the edit page.

type Text = Messages["staff"];

/** The page's main buttons, as in the mockups. */
export const heroButton =
  "inline-flex h-11.5 items-center justify-center gap-2 rounded-nav bg-tangerine px-4.5 text-body font-semibold whitespace-nowrap text-charcoal transition-[filter] duration-150 hover:brightness-95 disabled:cursor-wait disabled:opacity-70";
export const primaryButton =
  "inline-flex h-12 items-center justify-center gap-2 rounded-control bg-green px-5 text-body font-semibold text-white transition-colors duration-150 hover:bg-green-hover disabled:cursor-wait disabled:opacity-70 md:h-10";
export const secondaryButton =
  "inline-flex h-12 items-center justify-center gap-2 rounded-control border border-green bg-surface px-5 text-body font-semibold text-green transition-colors duration-150 hover:bg-green-tint disabled:cursor-wait disabled:opacity-70 md:h-10";
export const dangerButton =
  "inline-flex h-12 items-center justify-center gap-2 rounded-control border border-danger bg-surface px-5 text-body font-semibold text-danger transition-colors duration-150 hover:bg-danger-bg disabled:cursor-wait disabled:opacity-70 md:h-10";

/** Round photo, or the first letter when there is none. */
export function StaffPhoto({ member, size }: { member: Pick<StaffMember, "fullName" | "photoUrl">; size: "sm" | "lg" }) {
  const box = size === "sm" ? "size-9 text-body-sm" : "size-24 text-title";
  if (member.photoUrl) {
    // A signed link that expires, so next/image can't cache it; a plain img is right here.
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={member.photoUrl} alt="" className={`${box} shrink-0 rounded-full bg-surface-muted object-cover`} />;
  }
  return (
    <span aria-hidden="true" className={`${box} flex shrink-0 items-center justify-center rounded-full bg-green-tint font-semibold text-green`}>
      {member.fullName.trim().charAt(0).toUpperCase()}
    </span>
  );
}

/** One status for a login, the most important first: off, locked, waiting, active. */
export function StatusBadge({ member, text }: { member: StaffMember; text: Text }) {
  const [Icon, label, colours] = !member.isActive
    ? [CircleOff, text.off, "bg-surface-muted text-text-muted"]
    : member.locked
      ? [Lock, text.locked, "bg-danger-bg text-danger"]
      : member.mustChangePassword
        ? [Clock, text.firstLogin, "bg-warning-bg text-warning"]
        : [CircleCheck, text.active, "bg-good-bg text-good"];
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-3 py-0.5 text-caption whitespace-nowrap ${colours}`}>
      <Icon size={14} strokeWidth={2} aria-hidden="true" />
      {label}
    </span>
  );
}

export function RoleLabel({ member, text }: { member: StaffMember; text: Text }) {
  return member.role === "super_admin" ? (
    <span className="inline-flex items-center gap-1 font-medium text-burnt-orange">
      <ShieldAlert size={15} strokeWidth={2} aria-hidden="true" />
      {text.superAdmin}
    </span>
  ) : (
    <span className={member.roleName ? "" : "text-text-muted"}>{member.roleName ?? text.noRole}</span>
  );
}

/** Shown to anyone but Super Admin. */
export function NoAccess({ text }: { text: Text }) {
  return (
    <section className="rounded-card bg-surface p-6 shadow-card">
      <p className="text-body text-text-muted">{text.noAccess}</p>
    </section>
  );
}

export function BackLink({ text }: { text: Text }) {
  return (
    <Link href="/settings/staff" className="mt-1 inline-flex h-9 items-center gap-1.5 rounded-control pr-2 text-body-sm font-medium text-green hover:underline">
      <ArrowLeft size={18} strokeWidth={1.9} aria-hidden="true" />
      {text.back}
    </Link>
  );
}
