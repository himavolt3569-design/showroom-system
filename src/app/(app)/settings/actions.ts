"use server";

import { revalidatePath } from "next/cache";
import { SUMMARY_TIMES } from "@/lib/alert-rules";
import { requireSuperAdmin } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { checkPct } from "@/lib/shop-bill-rules";
import { createClient } from "@/lib/supabase/server";

// Settings → General (T15). Super Admin only, as himself (RLS checks it again,
// and the change log names him). The shops' percentage needs "Change prices" (T34).

/** Switches suppliers and purchase bills on or off for everyone. */
export async function setSuppliersOn(on: boolean): Promise<{ ok: boolean }> {
  await requireSuperAdmin();
  const supabase = await createClient();
  const { data, error } = await supabase.from("company_settings").update({ suppliers_on: on === true }).eq("id", true).select("suppliers_on");
  if (error || !data?.length) {
    console.error("setSuppliersOn:", error?.code, error?.message ?? "no row");
    return { ok: false };
  }
  // The menu (every page) and the supplier pages change.
  revalidatePath("/", "layout");
  return { ok: true };
}

const PRINTER_COLUMNS = { print_a4_on: true, print_58_on: true, print_80_on: true } as const;
export type PrinterKey = keyof typeof PRINTER_COLUMNS;

/** Switches one printer type on or off (T16): it only hides that choice when printing. */
export async function setPrinterOn(key: PrinterKey, on: boolean): Promise<{ ok: boolean }> {
  await requireSuperAdmin();
  if (!Object.hasOwn(PRINTER_COLUMNS, key)) return { ok: false };
  const supabase = await createClient();
  const { data, error } = await supabase.from("company_settings").update({ [key]: on === true }).eq("id", true).select(key);
  if (error || !data?.length) {
    console.error("setPrinterOn:", error?.code, error?.message ?? "no row");
    return { ok: false };
  }
  revalidatePath("/settings");
  revalidatePath("/inventory/barcodes");
  return { ok: true };
}

/** Switches VAT on sales on or off for the whole company (T23). Each place then has its own switch. */
export async function setSalesVatOn(on: boolean): Promise<{ ok: boolean }> {
  await requireSuperAdmin();
  const supabase = await createClient();
  const { data, error } = await supabase.from("company_settings").update({ sales_vat_on: on === true }).eq("id", true).select("sales_vat_on");
  if (error || !data?.length) {
    console.error("setSalesVatOn:", error?.code, error?.message ?? "no row");
    return { ok: false };
  }
  revalidatePath("/", "layout");
  return { ok: true };
}

const PLACE_COLUMNS = { selling_on: true, vat_on: true } as const;

/** One place's switch (T23): "sells at the counter" or "charges VAT". */
export async function setPlaceSwitch(placeId: string, column: keyof typeof PLACE_COLUMNS, on: boolean): Promise<{ ok: boolean }> {
  await requireSuperAdmin();
  if (!Object.hasOwn(PLACE_COLUMNS, column) || !/^[0-9a-f-]{36}$/.test(placeId)) return { ok: false };
  const supabase = await createClient();
  const { data, error } = await supabase.from("locations").update({ [column]: on === true }).eq("id", placeId).is("deleted_at", null).select("id");
  if (error || !data?.length) {
    console.error("setPlaceSwitch:", error?.code, error?.message ?? "no row");
    return { ok: false };
  }
  revalidatePath("/", "layout");
  return { ok: true };
}

/** When the daily sales summary appears in the bell (T25): "" = the next morning, or a time like "20:00". */
export async function setSummaryTime(time: string): Promise<{ ok: boolean }> {
  await requireSuperAdmin();
  if (time !== "" && !SUMMARY_TIMES.includes(time)) return { ok: false };
  const supabase = await createClient();
  const { data, error } = await supabase.from("company_settings").update({ sales_alert_at: time || null }).eq("id", true).select("id");
  if (error || !data?.length) {
    console.error("setSummaryTime:", error?.code, error?.message ?? "no row");
    return { ok: false };
  }
  revalidatePath("/settings");
  return { ok: true };
}

/** Warn when an agent holds cash with no hand-over for more than this many days (T54), 1–60. */
export async function setAgentCashDays(days: number): Promise<{ ok: boolean }> {
  await requireSuperAdmin();
  if (!Number.isInteger(days) || days < 1 || days > 60) return { ok: false };
  const supabase = await createClient();
  const { data, error } = await supabase.from("company_settings").update({ agent_cash_days: days }).eq("id", true).select("id");
  if (error || !data?.length) {
    console.error("setAgentCashDays:", error?.code, error?.message ?? "no row");
    return { ok: false };
  }
  revalidatePath("/", "layout");
  return { ok: true };
}

export type CompanyDetails = { name: string; address: string; phone: string; pan: string };
export type CompanyFail = "badPan" | "tooLong" | "failed";

/** The company's name, address, phone and PAN for receipts (T23c). Empty boxes are cleared. */
export async function setCompanyDetails(d: CompanyDetails): Promise<{ ok: true } | { ok: false; reason: CompanyFail }> {
  await requireSuperAdmin();
  const tidy = (v: unknown) => String(v ?? "").trim().replace(/\s+/g, " ") || null;
  const row = { company_name: tidy(d.name), company_address: tidy(d.address), company_phone: tidy(d.phone), company_pan: tidy(d.pan) };
  if (row.company_pan !== null && !/^[0-9]{9}$/.test(row.company_pan)) return { ok: false, reason: "badPan" };
  if ((row.company_name?.length ?? 0) > 80 || (row.company_address?.length ?? 0) > 160 || (row.company_phone?.length ?? 0) > 60) {
    return { ok: false, reason: "tooLong" };
  }
  const supabase = await createClient();
  const { data, error } = await supabase.from("company_settings").update(row).eq("id", true).select("id");
  if (error || !data?.length) {
    console.error("setCompanyDetails:", error?.code, error?.message ?? "no row");
    return { ok: false, reason: "failed" };
  }
  revalidatePath("/settings");
  revalidatePath("/sales", "layout");
  return { ok: true };
}

/** What external shops pay off MRP by default (T34). Needs "Change prices"; set_normal_shop_pct() checks it again. */
export async function setNormalShopPct(text: string): Promise<{ ok: true } | { ok: false; reason: "badPct" | "failed" }> {
  if (!(await can("prices.edit"))) return { ok: false, reason: "failed" };
  const pct = checkPct(String(text ?? ""));
  if (pct === null) return { ok: false, reason: "badPct" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_normal_shop_pct", { p_pct: pct });
  if (error) {
    console.error("setNormalShopPct:", error.code, error.message);
    return { ok: false, reason: error.message === "bad_pct" ? "badPct" : "failed" };
  }
  revalidatePath("/settings");
  return { ok: true };
}
