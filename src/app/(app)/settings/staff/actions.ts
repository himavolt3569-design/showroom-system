"use server";

import { revalidatePath } from "next/cache";
import { agentFail, type AgentResult } from "@/lib/agents";
import { getCurrentUser, requireSuperAdmin } from "@/lib/auth";
import { getStaff, isUuid, makeHandover, uploadStaffPhoto, type Handover } from "@/lib/staff";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { makeLogin, resetLogin, switchLogin } from "@/lib/logins";
import { checkStaff, isAcceptablePhoto, type StaffInput } from "@/lib/validation/staff";

// Staff page actions (T5). Every one checks for Super Admin first: Server Actions
// can be called directly, not only from the page.

const STAFF_PATH = "/settings/staff";

export type FormProblem = "badName" | "badEmail" | "badPhone" | "badPhoto" | "badRole" | "emailTaken" | "failed";

export type StaffFormState =
  | { status: "idle" }
  | { status: "invalid"; problems: FormProblem[]; values: StaffInput & { roleId: string | null } }
  | { status: "saved"; at: number }
  | { status: "created"; handover: Handover };

type Values = StaffInput & { roleId: string | null };

/**
 * The form's fields, checked. Returns the problems instead when something is
 * wrong. A role is needed unless `needsRole` is false (a Super Admin's profile).
 */
async function readForm(
  formData: FormData,
  needsRole: boolean,
): Promise<{ input: StaffInput; roleId: string | null; photo: File | null } | { problems: FormProblem[]; values: Values }> {
  const check = checkStaff({ fullName: formData.get("fullName"), email: formData.get("email"), phone: formData.get("phone") });
  const file = formData.get("photo");
  const photo = file instanceof File && file.size > 0 ? file : null;
  const roleText = String(formData.get("roleId") ?? "");
  const roleId = needsRole && isUuid(roleText) && (await roleExists(roleText)) ? roleText : null;

  const problems: FormProblem[] = check.ok ? [] : [...check.problems];
  if (needsRole && !roleId) problems.push("badRole");
  if (photo && !isAcceptablePhoto(photo)) problems.push("badPhoto");
  return problems.length ? { problems, values: { ...check.value, roleId: roleText || null } } : { input: check.value, roleId, photo };
}

async function roleExists(id: string): Promise<boolean> {
  const supabase = await createClient();
  // Never the Shop login role (T57): it is for shops' logins only.
  const { data } = await supabase.from("roles").select("id").eq("id", id).eq("is_shop", false).is("deleted_at", null).maybeSingle();
  return Boolean(data);
}

export async function createStaff(_previous: StaffFormState, formData: FormData): Promise<StaffFormState> {
  const me = await requireSuperAdmin();
  const form = await readForm(formData, true);
  if ("problems" in form) return { status: "invalid", problems: form.problems, values: form.values };
  const { input, roleId, photo } = form;
  const values = { ...input, roleId };

  const made = await makeLogin(me.id, { fullName: input.fullName, email: input.email, phone: input.phone, profile: { role: "staff", role_id: roleId! } });
  if (!made.ok) return { status: "invalid", problems: [made.problem], values };
  const { id, password } = made;
  const admin = createAdminClient(me.id);

  if (photo) {
    try {
      const path = await uploadStaffPhoto(id, photo);
      await admin.from("profiles").update({ photo_path: path }).eq("id", id);
    } catch (problem) {
      // The login is made; the photo can be added again from the edit page.
      console.error("createStaff: photo", problem instanceof Error ? problem.message : problem);
    }
  }

  revalidatePath(STAFF_PATH);
  return { status: "created", handover: await makeHandover(input.fullName, input.email, password) };
}

export async function updateStaff(id: string, _previous: StaffFormState, formData: FormData): Promise<StaffFormState> {
  const me = await requireSuperAdmin();
  const current = await getStaff(id);
  const isStaff = current?.role !== "super_admin";
  const form = await readForm(formData, isStaff);
  if ("problems" in form) return { status: "invalid", problems: form.problems, values: form.values };
  const { input, roleId, photo } = form;
  const values = { ...input, roleId };
  if (!current) return { status: "invalid", problems: ["failed"], values };

  const admin = createAdminClient(me.id);
  if (input.email !== current.email) {
    const { error } = await admin.auth.admin.updateUserById(id, { email: input.email, email_confirm: true });
    if (error) {
      if (error.code === "email_exists") return { status: "invalid", problems: ["emailTaken"], values };
      console.error("updateStaff: email", error.code, error.message);
      return { status: "invalid", problems: ["failed"], values };
    }
    // Only the server may change the email column (it must match the login).
    const { error: emailError } = await admin.from("profiles").update({ email: input.email }).eq("id", id);
    if (emailError) {
      console.error("updateStaff: profile email", emailError.message);
      return { status: "invalid", problems: ["failed"], values };
    }
  }

  const changes: { full_name: string; phone: string | null; photo_path?: string; role_id?: string | null } = {
    full_name: input.fullName,
    phone: input.phone,
  };
  if (isStaff) changes.role_id = roleId;
  if (photo) {
    try {
      changes.photo_path = await uploadStaffPhoto(id, photo);
    } catch (problem) {
      console.error("updateStaff: photo", problem instanceof Error ? problem.message : problem);
      return { status: "invalid", problems: ["badPhoto"], values };
    }
  }

  // As Super Admin himself, so the change is his (RLS checks it; T7 records it).
  const supabase = await createClient();
  const { error } = await supabase.from("profiles").update(changes).eq("id", id);
  if (error) {
    console.error("updateStaff: profile", error.code, error.message);
    return { status: "invalid", problems: ["failed"], values };
  }

  revalidatePath(STAFF_PATH);
  return { status: "saved", at: Date.now() };
}

export type LoginActionResult = { ok: true; handover?: Handover } | { ok: false };

/** Staff that a login action may touch: anyone but a Super Admin, and never yourself. */
async function staffTarget(id: string) {
  const me = await requireSuperAdmin();
  if (!isUuid(id) || id === me.id) return null;
  const target = await getStaff(id);
  if (!target || target.role === "super_admin") return null;
  return { me, target };
}

/** Switches a login off or on (src/lib/logins.ts says how). */
export async function setLoginOn(id: string, turnOn: boolean): Promise<LoginActionResult> {
  const found = await staffTarget(id);
  if (!found || !(await switchLogin(found.me.id, id, turnOn))) return { ok: false };
  revalidatePath(STAFF_PATH);
  return { ok: true };
}

export async function unlockStaff(id: string): Promise<LoginActionResult> {
  const found = await staffTarget(id);
  if (!found) return { ok: false };
  const { error } = await createAdminClient(found.me.id).rpc("unlock_login", { p_email: found.target.email, p_unlocked_by: found.me.id });
  if (error) {
    console.error("unlockStaff:", error.message);
    return { ok: false };
  }
  revalidatePath(STAFF_PATH);
  return { ok: true };
}

/** A new temporary password for someone who forgot theirs (src/lib/logins.ts). */
export async function resetStaffPassword(id: string): Promise<LoginActionResult> {
  const found = await staffTarget(id);
  if (!found) return { ok: false };
  const handover = await resetLogin(found.me.id, found.target);
  if (!handover) return { ok: false };
  revalidatePath(STAFF_PATH);
  return { ok: true, handover };
}

/**
 * Agent on (T46): makes their bag, "<name>'s bag", or switches it back on.
 * Off: refused while the bag holds goods or they still have shops. Super
 * Admin only; set_agent() checks it again and the change log names them.
 */
export async function setAgent(profileId: string, on: boolean): Promise<AgentResult> {
  const me = await getCurrentUser();
  if (me.role !== "super_admin" || !isUuid(profileId) || typeof on !== "boolean") return { ok: false, problem: "not_allowed" };
  // Staff only: getStaff() never finds a shop's login (T57).
  if (!(await getStaff(profileId))) return { ok: false, problem: "not_allowed" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_agent", { p_profile: profileId, p_on: on });
  if (error) return agentFail("setAgent", error);
  // A bag is a place: every place picker and the menu change with it.
  revalidatePath("/", "layout");
  return { ok: true };
}

/**
 * An agent's own commission % (T51): "" = empty, each product's own % is used.
 * Super Admin only; set_agent_commission() checks it again and the change log
 * names them. Counts only for his new bills.
 */
export async function setAgentCommission(profileId: string, pct: string): Promise<{ ok: true } | { ok: false; problem: "bad_pct" | "not_allowed" | "not_an_agent" | "failed" }> {
  const me = await getCurrentUser();
  if (me.role !== "super_admin" || !isUuid(profileId) || typeof pct !== "string") return { ok: false, problem: "not_allowed" };
  const typed = pct.trim();
  if (typed !== "" && !/^\d{1,3}(\.\d{1,2})?$/.test(typed)) return { ok: false, problem: "bad_pct" };
  const value = typed === "" ? null : Number(typed);
  if (value !== null && value > 100) return { ok: false, problem: "bad_pct" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_agent_commission", { p_profile: profileId, p_pct: value });
  if (error) {
    if (error.message.includes("bad_pct")) return { ok: false, problem: "bad_pct" };
    if (error.message.includes("not_agent")) return { ok: false, problem: "not_an_agent" };
    if (error.code === "42501") return { ok: false, problem: "not_allowed" };
    console.error("setAgentCommission:", error.code, error.message);
    return { ok: false, problem: "failed" };
  }
  revalidatePath(`${STAFF_PATH}/${profileId}`);
  return { ok: true };
}
