"use server";

import { revalidatePath } from "next/cache";
import { requireErpSession } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type {
  Json,
  OfflineSalePayloadInput,
  OfflineSalesBatchResult,
} from "@/types/database";

export async function syncOfflineSalesBatchAction(
  sellerOrgId: string,
  sales: OfflineSalePayloadInput[]
): Promise<OfflineSalesBatchResult> {
  const session = await requireErpSession([
    "SUPER_ADMIN",
    "SHOWROOM_ADMIN",
    "SHOPKEEPER",
    "SUB_DEALER",
  ]);

  if (
    (session.role === "SHOPKEEPER" || session.role === "SUB_DEALER") &&
    sellerOrgId !== session.orgId
  ) {
    return {
      processed_count: 0,
      duplicate_count: 0,
      failed_count: sales.length,
      results: sales.map((s) => ({
        idempotency_key: s.idempotency_key,
        status: "FAILED",
        error: "Unauthorized: cannot sync sales for another organization.",
      })),
    };
  }

  if (!sales || sales.length === 0) {
    return {
      processed_count: 0,
      duplicate_count: 0,
      failed_count: 0,
      results: [],
    };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("process_offline_sales_batch", {
    p_seller_org_id: sellerOrgId,
    p_sales: sales as unknown as Json,
  });

  if (error) {
    return {
      processed_count: 0,
      duplicate_count: 0,
      failed_count: sales.length,
      results: sales.map((s) => ({
        idempotency_key: s.idempotency_key,
        status: "FAILED",
        error: error.message,
      })),
    };
  }

  revalidatePath("/pos");
  revalidatePath("/dispatch");
  revalidatePath("/dashboard");
  revalidatePath("/barcodes");
  revalidatePath("/settlements");

  return data as unknown as OfflineSalesBatchResult;
}
