import "server-only";
import { cache } from "react";
import { getCurrentUser } from "./auth";
import { createClient } from "./supabase/server";

// Sales at the counter (T23). T23a: the company's VAT-on-sales switch; the
// counter itself comes in T23b.

/** VAT on sales is switched on for the company (Settings → General). Read once per request. */
export const salesVatOn = cache(async (): Promise<boolean> => {
  await getCurrentUser();
  const supabase = await createClient();
  const { data, error } = await supabase.from("company_settings").select("sales_vat_on").maybeSingle();
  if (error) throw new Error(`Couldn't read company settings: ${error.message}`);
  return Boolean((data as { sales_vat_on: boolean } | null)?.sales_vat_on);
});
