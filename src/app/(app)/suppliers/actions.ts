"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { nepalToday } from "@/lib/batches";
import { can } from "@/lib/permissions";
import { purchasesOn, uploadSupplierPhoto } from "@/lib/purchases";
import { isUuid } from "@/lib/staff";
import { createClient } from "@/lib/supabase/server";
import {
  checkCancelReason, checkPayment, checkSupplier,
  type PaymentForm, type PaymentProblem, type SupplierForm, type SupplierProblem,
} from "@/lib/validation/purchase";
import { isAcceptablePhoto } from "@/lib/validation/staff";

// Suppliers and payments (T15). Every action checks the switch and "Manage
// purchases" first (Server Actions can be called directly), then writes as the
// logged-in person, so RLS checks again and the change log names them.

/** Why an action couldn't do it (labels in suppliers.fails / suppliers.problems). */
export type SupplierFail = "off" | "notAllowed" | "nameTaken" | "hasBalance" | "supplierGone" | "alreadyCancelled" | "badReason" | "failed";

async function blocked(): Promise<"off" | "notAllowed" | null> {
  const [on, allowed] = await Promise.all([purchasesOn(), can("purchase.manage")]);
  return !on ? "off" : !allowed ? "notAllowed" : null;
}

function failOf(error: { code?: string; message: string }, where: string): SupplierFail {
  const m = error.message;
  if (m.includes("purchases_off")) return "off";
  if (error.code === "42501") return "notAllowed";
  if (error.code === "23505") return "nameTaken";
  if (m.includes("supplier_has_balance")) return "hasBalance";
  if (m.includes("supplier_deleted")) return "supplierGone";
  if (m.includes("already_cancelled")) return "alreadyCancelled";
  if (m.includes("bad_reason")) return "badReason";
  console.error(`${where}:`, error.code, m);
  return "failed";
}

function refresh() {
  revalidatePath("/suppliers", "layout");
  revalidatePath("/purchase", "layout");
}

// ---------------------------------------------------------------- Supplier form

export type SupplierFormProblem = SupplierProblem | "badPhoto" | SupplierFail;
export type SupplierFormState =
  | { status: "idle" }
  | { status: "invalid"; problems: SupplierFormProblem[]; values: SupplierForm }
  | { status: "saved"; at: number };

function readSupplier(formData: FormData) {
  const values: SupplierForm = {
    name: String(formData.get("name") ?? ""),
    phone: String(formData.get("phone") ?? ""),
    address: String(formData.get("address") ?? ""),
    panVat: String(formData.get("panVat") ?? ""),
    contactName: String(formData.get("contactName") ?? ""),
  };
  const file = formData.get("photo");
  const photo = file instanceof File && file.size > 0 ? file : null;
  const check = checkSupplier(values);
  const problems: SupplierFormProblem[] = check.ok ? [] : [...check.problems];
  if (photo && !isAcceptablePhoto(photo)) problems.push("badPhoto");
  return { values, photo, check, problems };
}

/** Uploads the photo and saves its path. The supplier is saved either way. */
async function savePhoto(id: string, photo: File | null): Promise<boolean> {
  if (!photo) return true;
  try {
    const path = await uploadSupplierPhoto(id, photo);
    const supabase = await createClient();
    const { error } = await supabase.from("suppliers").update({ photo_path: path }).eq("id", id);
    if (error) throw new Error(error.message);
    return true;
  } catch (problem) {
    console.error("supplier photo:", problem instanceof Error ? problem.message : problem);
    return false;
  }
}

export async function createSupplier(_previous: SupplierFormState, formData: FormData): Promise<SupplierFormState> {
  const { values, photo, check, problems } = readSupplier(formData);
  const stop = await blocked();
  if (stop) return { status: "invalid", problems: [stop], values };
  if (!check.ok || problems.length) return { status: "invalid", problems, values };

  const supabase = await createClient();
  const { data, error } = await supabase.from("suppliers").insert(check.payload).select("id").single();
  if (error) return { status: "invalid", problems: [failOf(error, "createSupplier")], values };
  const id = (data as { id: string }).id;
  await savePhoto(id, photo);
  refresh();
  redirect(`/suppliers/${id}`);
}

export async function updateSupplier(id: string, _previous: SupplierFormState, formData: FormData): Promise<SupplierFormState> {
  const { values, photo, check, problems } = readSupplier(formData);
  const stop = await blocked();
  if (stop) return { status: "invalid", problems: [stop], values };
  if (!isUuid(id)) return { status: "invalid", problems: ["failed"], values };
  if (!check.ok || problems.length) return { status: "invalid", problems, values };

  const supabase = await createClient();
  const { data, error } = await supabase.from("suppliers").update(check.payload).eq("id", id).is("deleted_at", null).select("id");
  if (error) return { status: "invalid", problems: [failOf(error, "updateSupplier")], values };
  if (!data?.length) return { status: "invalid", problems: ["supplierGone"], values };
  if (!(await savePhoto(id, photo))) return { status: "invalid", problems: ["failed"], values };
  refresh();
  return { status: "saved", at: Date.now() };
}

/** The bill form's "Add “name” as a new supplier". Returns it, or null when it couldn't. */
export async function quickAddSupplier(name: string): Promise<{ id: string; name: string } | null> {
  if (await blocked()) return null;
  const check = checkSupplier({ name, phone: "", address: "", panVat: "", contactName: "" });
  if (!check.ok) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.from("suppliers").insert(check.payload).select("id, name").single();
  if (error) {
    failOf(error, "quickAddSupplier");
    return null;
  }
  refresh();
  return data as { id: string; name: string };
}

export async function deleteSupplier(id: string): Promise<{ ok: true } | { ok: false; reason: SupplierFail }> {
  const stop = await blocked();
  if (stop) return { ok: false, reason: stop };
  if (!isUuid(id)) return { ok: false, reason: "failed" };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("suppliers")
    .update({ deleted_at: new Date().toISOString() })
    .eq("id", id)
    .is("deleted_at", null)
    .select("id");
  if (error) return { ok: false, reason: failOf(error, "deleteSupplier") };
  if (!data?.length) return { ok: false, reason: "supplierGone" };
  refresh();
  revalidatePath("/settings/records");
  return { ok: true };
}

// ---------------------------------------------------------------- Payments

export type PayResult = { ok: true } | { ok: false; problems: PaymentProblem[]; reason?: SupplierFail };

export async function savePayment(form: PaymentForm): Promise<PayResult> {
  const stop = await blocked();
  if (stop) return { ok: false, problems: [], reason: stop };
  const check = checkPayment(form, await nepalToday());
  if (!check.ok) return { ok: false, problems: check.problems };

  const supabase = await createClient();
  const { error } = await supabase.rpc("save_supplier_payment", { p: check.payload });
  if (error) {
    if (error.message.includes("bad_date")) return { ok: false, problems: ["futureDate"] };
    return { ok: false, problems: [], reason: failOf(error, "savePayment") };
  }
  refresh();
  return { ok: true };
}

export async function cancelPayment(id: string, reasonText: string): Promise<{ ok: true } | { ok: false; reason: SupplierFail }> {
  const stop = await blocked();
  if (stop) return { ok: false, reason: stop };
  const reason = checkCancelReason(reasonText);
  if (!reason) return { ok: false, reason: "badReason" };
  if (!isUuid(id)) return { ok: false, reason: "failed" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("cancel_supplier_payment", { p_id: id, p_reason: reason });
  if (error) return { ok: false, reason: failOf(error, "cancelPayment") };
  refresh();
  return { ok: true };
}
