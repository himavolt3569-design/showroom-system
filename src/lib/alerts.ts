import "server-only";
import { cache } from "react";
import { toAlert, summaryTime, type Alert, type AlertRow } from "./alert-rules";
import { getCurrentUser } from "./auth";
import { loadPictures } from "./pictures";
import { createClient } from "./supabase/server";

// Alerts in the bell (T25). The database decides who sees what and when
// (my_alerts()); this reads them as the logged-in person.

/**
 * The logged-in person's alerts, newest first. The bell is on every page, so
 * a failure here never breaks the page: it logs and shows no alerts.
 */
export async function loadMyAlerts(): Promise<Alert[]> {
  await getCurrentUser();
  const supabase = await createClient();
  try {
    const { data, error } = await supabase.rpc("my_alerts");
    if (error) throw new Error(`${error.code} ${error.message}`);
    const rows = data as AlertRow[];
    // Pictures only when a stock or expiry alert needs one.
    const picture = rows.some((r) => r.product_id) ? await loadPictures() : null;
    return rows
      .map((r) => toAlert(r, r.product_id && picture ? picture(r.product_id) : null))
      .filter((a): a is Alert => a !== null);
  } catch (e) {
    console.error("loadMyAlerts:", e instanceof Error ? e.message : e);
    return [];
  }
}

/** When the daily sales summary appears (Settings → General): "" = the next morning, or "20:00". */
export const loadSummaryTime = cache(async (): Promise<string> => {
  await getCurrentUser();
  const supabase = await createClient();
  const { data, error } = await supabase.from("company_settings").select("sales_alert_at").maybeSingle();
  if (error) throw new Error(`Couldn't read company settings: ${error.message}`);
  return summaryTime((data as { sales_alert_at: string | null } | null)?.sales_alert_at);
});
