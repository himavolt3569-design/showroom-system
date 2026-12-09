"use server";

import { revalidatePath } from "next/cache";
import { requireSuperAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

// Settings → General (T15). Super Admin only, as himself (RLS checks it again,
// and the change log names him).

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
