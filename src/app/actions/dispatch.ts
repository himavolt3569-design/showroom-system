"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireErpSession } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type {
  DispatchBarcodeItemInput,
  Json,
  ReceiveItemInput,
} from "@/types/database";

export interface DispatchActionResponse {
  ok: boolean;
  error?: string;
  message?: string;
  data?: Record<string, unknown>;
}

const dispatchInputSchema = z.object({
  idempotencyKey: z.string().min(6).optional(),
  fromOrgId: z.string().uuid("Invalid origin organization."),
  toOrgId: z.string().uuid("Select a valid destination shop."),
  barcodes: z
    .array(
      z.object({
        barcode: z.string().trim().min(3),
        quantity: z.number().int().positive().optional(),
      })
    )
    .min(1, "Scan or select at least one barcode to dispatch."),
  transporterName: z.string().trim().optional().nullable(),
  vehicleNumber: z.string().trim().optional().nullable(),
  driverName: z.string().trim().optional().nullable(),
  driverPhone: z.string().trim().optional().nullable(),
  waybillNumber: z.string().trim().optional().nullable(),
  notes: z.string().trim().optional().nullable(),
});

const receiveInputSchema = z.object({
  idempotencyKey: z.string().min(6).optional(),
  manifestId: z.string().uuid("Invalid manifest ID."),
  items: z
    .array(
      z.object({
        barcode: z.string().trim().min(3),
        received_qty: z.number().int().min(0).optional(),
        damaged_qty: z.number().int().min(0).optional(),
        short_qty: z.number().int().min(0).optional(),
        discrepancy_notes: z.string().trim().optional(),
      })
    )
    .min(1, "Select or scan at least one item to receive."),
  notes: z.string().trim().optional().nullable(),
});

export async function createDispatchShipmentAction(rawInput: {
  idempotencyKey?: string;
  fromOrgId: string;
  toOrgId: string;
  barcodes: DispatchBarcodeItemInput[];
  transporterName?: string | null;
  vehicleNumber?: string | null;
  driverName?: string | null;
  driverPhone?: string | null;
  waybillNumber?: string | null;
  notes?: string | null;
}): Promise<DispatchActionResponse> {
  await requireErpSession([
    "SUPER_ADMIN",
    "SHOWROOM_ADMIN",
    "DISPATCH_OFFICER",
  ]);

  const parsed = dispatchInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid dispatch payload.",
    };
  }

  const d = parsed.data;
  const supabase = await createSupabaseServerClient();
  const idemKey = d.idempotencyKey ?? `DISP-${crypto.randomUUID()}`;

  const { data, error } = await supabase.rpc("dispatch_shipment", {
    p_idempotency_key: idemKey,
    p_from_org_id: d.fromOrgId,
    p_to_org_id: d.toOrgId,
    p_barcodes: d.barcodes as unknown as Json,
    p_transporter_name: d.transporterName || null,
    p_vehicle_number: d.vehicleNumber || null,
    p_driver_name: d.driverName || null,
    p_driver_phone: d.driverPhone || null,
    p_waybill_number: d.waybillNumber || null,
    p_notes: d.notes || null,
  });

  if (error) {
    return { ok: false, error: error.message };
  }

  const res = (data ?? {}) as Record<string, unknown>;

  revalidatePath("/dispatch");
  revalidatePath("/barcodes");
  revalidatePath("/catalog");
  revalidatePath("/dashboard");
  revalidatePath("/pos");

  return {
    ok: true,
    message: `Dispatched manifest ${String(res.manifest_number ?? "")} (${String(
      res.total_items_count ?? 0
    )} units).`,
    data: res,
  };
}

export async function receiveDispatchShipmentAction(rawInput: {
  idempotencyKey?: string;
  manifestId: string;
  items: ReceiveItemInput[];
  notes?: string | null;
}): Promise<DispatchActionResponse> {
  await requireErpSession([
    "SUPER_ADMIN",
    "SHOWROOM_ADMIN",
    "DISPATCH_OFFICER",
    "PROVINCE_MANAGER",
    "SHOPKEEPER",
    "SUB_DEALER",
  ]);

  const parsed = receiveInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid receive payload.",
    };
  }

  const d = parsed.data;
  const supabase = await createSupabaseServerClient();
  const idemKey = d.idempotencyKey ?? `REC-${crypto.randomUUID()}`;

  const { data, error } = await supabase.rpc("receive_shipment", {
    p_idempotency_key: idemKey,
    p_manifest_id: d.manifestId,
    p_items: d.items as unknown as Json,
    p_notes: d.notes || null,
  });

  if (error) {
    return { ok: false, error: error.message };
  }

  const res = (data ?? {}) as Record<string, unknown>;

  revalidatePath("/dispatch");
  revalidatePath("/barcodes");
  revalidatePath("/catalog");
  revalidatePath("/dashboard");
  revalidatePath("/pos");

  return {
    ok: true,
    message: `Manifest ${String(res.manifest_number ?? "")} updated: ${String(
      res.status ?? "RECEIVED"
    )}.`,
    data: res,
  };
}
