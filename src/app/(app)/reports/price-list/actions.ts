"use server";

import { revalidatePath } from "next/cache";
import { requireSuperAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

// The price list's share link (T19). Super Admin only; the database checks again.

async function setLink(on: boolean, fresh: boolean): Promise<void> {
  await requireSuperAdmin();
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_price_link", { p_on: on, p_new_token: fresh });
  if (error) {
    console.error("set_price_link:", error.code, error.message);
    throw new Error("Couldn't change the price list link.");
  }
  revalidatePath("/reports/price-list");
}

/** Switches the public link on or off. */
export async function setPriceLinkOn(on: boolean): Promise<void> {
  await setLink(on === true, false);
}

/** Makes a new link (the old one stops working) and switches it on. */
export async function makeNewPriceLink(): Promise<void> {
  await setLink(true, true);
}
