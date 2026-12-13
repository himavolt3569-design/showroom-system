// Checks for the Staff form (T5). The database has the same rules
// (supabase/migrations/*_profiles.sql), so a bad value can't slip past either.

export type StaffInput = { fullName: string; email: string; phone: string | null };
export type StaffProblem = "badName" | "badEmail" | "badPhone";
export type StaffCheck = { ok: true; value: StaffInput } | { ok: false; problems: StaffProblem[]; value: StaffInput };

// Same as the profiles.phone check: digits, spaces and dashes, an optional +.
const PHONE = /^\+?[0-9][0-9 -]{5,18}[0-9]$/;
// Deliberately simple: something@something.something, no spaces.
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function checkStaff(form: { fullName?: unknown; email?: unknown; phone?: unknown }): StaffCheck {
  const fullName = String(form.fullName ?? "").replace(/\s+/g, " ").trim();
  const email = String(form.email ?? "").trim().toLowerCase();
  const phoneText = String(form.phone ?? "").trim();
  const value: StaffInput = { fullName, email, phone: phoneText || null };

  const problems: StaffProblem[] = [];
  if (!fullName || fullName.length > 100) problems.push("badName");
  if (!EMAIL.test(email) || email.length > 254) problems.push("badEmail");
  if (phoneText && !PHONE.test(phoneText)) problems.push("badPhone");

  return problems.length ? { ok: false, problems, value } : { ok: true, value };
}

/** Photos the Staff form accepts (the staff-photos bucket allows the same). */
export const PHOTO_TYPES = ["image/webp", "image/jpeg", "image/png"] as const;
export const MAX_PHOTO_BYTES = 512 * 1024;

export function isAcceptablePhoto(file: { type: string; size: number }, maxBytes = MAX_PHOTO_BYTES): boolean {
  return (PHOTO_TYPES as readonly string[]).includes(file.type) && file.size > 0 && file.size <= maxBytes;
}
