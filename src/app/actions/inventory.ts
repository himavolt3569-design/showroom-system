"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireErpSession } from "@/lib/auth/session";
import { extractBarcodeString } from "@/lib/offline/syncEngine";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type {
  BarcodeRegistryRow,
  DispatchManifestRow,
  InventoryLedgerEventRow,
  OrganizationRow,
  ProductRow,
  SalesTransactionRow,
} from "@/types/database";

export interface ReturnActionResult {
  ok: boolean;
  error?: string;
  message?: string;
}

export interface BarcodeForensicsResult {
  ok: boolean;
  error?: string;
  scannedCode: string;
  hmacValid: boolean;
  expectedHmac: string | null;
  barcode: BarcodeRegistryRow | null;
  product: ProductRow | null;
  holderOrg: OrganizationRow | null;
  parentCarton: BarcodeRegistryRow | null;
  manifests: Array<{
    manifest: DispatchManifestRow;
    fromOrgName: string;
    toOrgName: string;
    dispatchedQty: number;
    receivedQty: number;
    damagedQty: number;
    shortQty: number;
    unitPrice: number;
  }>;
  sales: Array<{
    tx: SalesTransactionRow;
    sellerOrgName: string;
    quantity: number;
    soldUnitPrice: number;
    autoReceived: boolean;
  }>;
  ledgerEvents: Array<
    InventoryLedgerEventRow & {
      orgName: string;
      counterpartyOrgName: string | null;
    }
  >;
}

const returnSchema = z.object({
  barcode: z.string().trim().min(4, "Enter or scan a valid barcode."),
  returnType: z.enum([
    "RETURN_TO_SHOWROOM",
    "RETURN_FROM_CUSTOMER",
    "DAMAGE_QUARANTINE",
  ]),
  quantity: z.coerce.number().int().positive("Quantity must be at least 1."),
  isDefective: z.boolean(),
  reason: z.string().trim().max(300).optional(),
});

export async function processInventoryReturnAction(
  _prevState: ReturnActionResult,
  formData: FormData
): Promise<ReturnActionResult> {
  const session = await requireErpSession([
    "SUPER_ADMIN",
    "SHOWROOM_ADMIN",
    "DISPATCH_OFFICER",
    "PROVINCE_MANAGER",
    "SHOPKEEPER",
  ]);

  const parsed = returnSchema.safeParse({
    barcode: extractBarcodeString(String(formData.get("barcode") ?? "")),
    returnType: formData.get("returnType"),
    quantity: formData.get("quantity") || 1,
    isDefective: formData.get("isDefective") === "on",
    reason: formData.get("reason")?.toString() ?? "",
  });

  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid RMA return payload.",
    };
  }

  const d = parsed.data;
  const supabase = await createSupabaseServerClient();
  const idemKey = `RMA-${crypto.randomUUID()}`;

  const { data: rpcData, error: rpcError } = await supabase.rpc(
    "process_inventory_return",
    {
      p_idempotency_key: idemKey,
      p_barcode: d.barcode,
      p_return_type: d.returnType,
      p_quantity: d.quantity,
      p_is_defective: d.isDefective,
      p_reason: d.reason || null,
    }
  );

  // Fallback path if migration 007 RPC has not yet been executed in SQL Editor
  if (
    rpcError &&
    (rpcError.code === "PGRST202" ||
      rpcError.message.includes("process_inventory_return"))
  ) {
    const admin = createSupabaseAdminClient();
    const { data: barcode } = await admin
      .from("barcode_registry")
      .select("*")
      .eq("barcode_string", d.barcode)
      .maybeSingle();

    if (!barcode) {
      return { ok: false, error: `Barcode ${d.barcode} not found in registry.` };
    }
    if (barcode.barcode_type === "MASTER_CARTON") {
      return {
        ok: false,
        error: "Process returns on individual unit or lot barcodes, not Master Cartons.",
      };
    }

    const { data: shopOrg } = await admin
      .from("organizations")
      .select("*")
      .eq("id", barcode.current_holder_org_id)
      .single();

    if (!shopOrg) {
      return { ok: false, error: "Holding organization not found." };
    }

    if (
      session.role === "SHOPKEEPER" &&
      barcode.current_holder_org_id !== session.orgId
    ) {
      return {
        ok: false,
        error: "Shopkeepers may only process returns for barcodes held by their own shop.",
      };
    }
    if (
      session.role === "PROVINCE_MANAGER" &&
      shopOrg.province_id !== session.provinceId
    ) {
      return {
        ok: false,
        error: "Province Managers may only process returns in their assigned province.",
      };
    }

    const { data: hqOrg } = await admin
      .from("organizations")
      .select("*")
      .eq("org_type", "SHOWROOM_HQ")
      .is("deleted_at", null)
      .limit(1)
      .maybeSingle();

    const { data: tierRow } = await admin
      .from("product_price_tiers")
      .select("unit_price")
      .eq("product_id", barcode.product_id ?? "")
      .eq("tier", "WHOLESALE")
      .eq("is_active", true)
      .maybeSingle();

    const unitCost = Number(tierRow?.unit_price ?? 0);
    const totalCredit = unitCost * d.quantity;
    const counterpartyId = shopOrg.parent_org_id ?? hqOrg?.id ?? null;

    if (d.returnType === "RETURN_TO_SHOWROOM") {
      if (!["AT_SHOPKEEPER", "AT_SUB_DEALER", "RETURNED"].includes(barcode.status)) {
        return { ok: false, error: `Cannot return barcode from status ${barcode.status}.` };
      }
      if (barcode.remaining_quantity < d.quantity || !hqOrg || !barcode.product_id) {
        return { ok: false, error: "Insufficient quantity or missing HQ/product." };
      }

      const { error: e1 } = await admin.from("inventory_ledger_events").insert({
        idempotency_key: `${idemKey}-RET`,
        org_id: shopOrg.id,
        counterparty_org_id: hqOrg.id,
        product_id: barcode.product_id,
        barcode_id: barcode.id,
        event_type: "RETURN_TO_SHOWROOM",
        quantity_delta: -d.quantity,
        unit_valuation: unitCost,
        reference_type: "RMA_RETURN",
        reference_id: barcode.id,
        performed_by: session.user.id,
        metadata: { defective: d.isDefective, reason: d.reason ?? "" },
      });
      if (e1) return { ok: false, error: e1.message };

      await admin.from("inventory_ledger_events").insert({
        idempotency_key: `${idemKey}-HQIN`,
        org_id: hqOrg.id,
        counterparty_org_id: shopOrg.id,
        product_id: barcode.product_id,
        barcode_id: barcode.id,
        event_type: d.isDefective ? "DAMAGE_QUARANTINE" : "RECEIVE_IN",
        quantity_delta: d.isDefective ? -d.quantity : d.quantity,
        unit_valuation: unitCost,
        reference_type: "RMA_RETURN",
        reference_id: barcode.id,
        performed_by: session.user.id,
        metadata: { source: "IN_TRANSIT", defective: d.isDefective, reason: d.reason ?? "" },
      });

      if (barcode.remaining_quantity === d.quantity) {
        await admin
          .from("barcode_registry")
          .update({
            status: d.isDefective ? "DAMAGED" : "IN_SHOWROOM",
            current_holder_org_id: hqOrg.id,
            current_manifest_id: null,
          })
          .eq("id", barcode.id);
      } else {
        await admin
          .from("barcode_registry")
          .update({ remaining_quantity: barcode.remaining_quantity - d.quantity })
          .eq("id", barcode.id);
      }

      if (counterpartyId && counterpartyId !== shopOrg.id && totalCredit > 0) {
        await admin.from("financial_settlements_ledger").insert({
          idempotency_key: `${idemKey}-FIN`,
          shop_org_id: shopOrg.id,
          counterparty_org_id: counterpartyId,
          entry_type: "RETURN_CREDIT_NOTE",
          dispatched_value_delta: -totalCredit,
          unsold_inventory_value_delta: -totalCredit,
          payable_debit_delta:
            shopOrg.settlement_mode === "CREDIT_WHOLESALE" ? -totalCredit : 0,
          reference_type: "RMA_RETURN",
          reference_id: barcode.id,
          description: `RMA return to Central Showroom (${d.quantity} × ${d.barcode})`,
          recorded_by: session.user.id,
        });
      }
    } else if (d.returnType === "RETURN_FROM_CUSTOMER") {
      if (!barcode.product_id) return { ok: false, error: "Barcode missing product." };
      if (barcode.remaining_quantity + d.quantity > barcode.initial_quantity) {
        return { ok: false, error: "Return quantity exceeds initial barcode quantity." };
      }

      const { error: e1 } = await admin.from("inventory_ledger_events").insert({
        idempotency_key: `${idemKey}-RET`,
        org_id: shopOrg.id,
        product_id: barcode.product_id,
        barcode_id: barcode.id,
        event_type: "RETURN_FROM_CUSTOMER",
        quantity_delta: d.quantity,
        unit_valuation: unitCost,
        reference_type: "CUSTOMER_RMA",
        reference_id: barcode.id,
        performed_by: session.user.id,
        metadata: { defective: d.isDefective, reason: d.reason ?? "" },
      });
      if (e1) return { ok: false, error: e1.message };

      if (d.isDefective) {
        await admin.from("inventory_ledger_events").insert({
          idempotency_key: `${idemKey}-DMG`,
          org_id: shopOrg.id,
          product_id: barcode.product_id,
          barcode_id: barcode.id,
          event_type: "DAMAGE_QUARANTINE",
          quantity_delta: -d.quantity,
          unit_valuation: unitCost,
          reference_type: "CUSTOMER_RMA",
          reference_id: barcode.id,
          performed_by: session.user.id,
          metadata: { reason: d.reason ?? "" },
        });
        await admin
          .from("barcode_registry")
          .update({
            status: barcode.remaining_quantity === 0 ? "DAMAGED" : barcode.status,
          })
          .eq("id", barcode.id);
      } else {
        await admin
          .from("barcode_registry")
          .update({
            status:
              shopOrg.org_type === "SUB_DEALER" ? "AT_SUB_DEALER" : "AT_SHOPKEEPER",
            remaining_quantity: barcode.remaining_quantity + d.quantity,
          })
          .eq("id", barcode.id);
      }

      if (counterpartyId && counterpartyId !== shopOrg.id && totalCredit > 0) {
        await admin.from("financial_settlements_ledger").insert({
          idempotency_key: `${idemKey}-FIN`,
          shop_org_id: shopOrg.id,
          counterparty_org_id: counterpartyId,
          entry_type: "RETURN_CREDIT_NOTE",
          realized_sold_value_delta: -totalCredit,
          unsold_inventory_value_delta: d.isDefective ? 0 : totalCredit,
          payable_debit_delta:
            shopOrg.settlement_mode === "CREDIT_WHOLESALE" ? 0 : -totalCredit,
          reference_type: "CUSTOMER_RMA",
          reference_id: barcode.id,
          description: `Customer return credit note (${d.quantity} × ${d.barcode})`,
          recorded_by: session.user.id,
        });
      }
    } else {
      if (
        !["IN_SHOWROOM", "AT_SHOPKEEPER", "AT_SUB_DEALER", "RETURNED"].includes(
          barcode.status
        )
      ) {
        return { ok: false, error: `Cannot quarantine from status ${barcode.status}.` };
      }
      if (barcode.remaining_quantity < d.quantity || !barcode.product_id) {
        return { ok: false, error: "Insufficient remaining quantity to quarantine." };
      }

      const { error: e1 } = await admin.from("inventory_ledger_events").insert({
        idempotency_key: `${idemKey}-RET`,
        org_id: shopOrg.id,
        product_id: barcode.product_id,
        barcode_id: barcode.id,
        event_type: "DAMAGE_QUARANTINE",
        quantity_delta: -d.quantity,
        unit_valuation: unitCost,
        reference_type: "DAMAGE_QUARANTINE",
        reference_id: barcode.id,
        performed_by: session.user.id,
        metadata: { reason: d.reason ?? "" },
      });
      if (e1) return { ok: false, error: e1.message };

      const nextRem = barcode.remaining_quantity - d.quantity;
      await admin
        .from("barcode_registry")
        .update({
          remaining_quantity: nextRem,
          status: nextRem === 0 ? "DAMAGED" : barcode.status,
        })
        .eq("id", barcode.id);
    }

    revalidatePath("/inventory");
    revalidatePath("/barcodes");
    revalidatePath("/catalog");
    revalidatePath("/dashboard");
    revalidatePath("/settlements");
    return {
      ok: true,
      message: `${d.returnType} processed for ${d.barcode} (${d.quantity} unit(s)).`,
    };
  }

  if (rpcError) {
    return { ok: false, error: rpcError.message };
  }

  const res = (rpcData ?? {}) as { credit_note_npr?: number };

  revalidatePath("/inventory");
  revalidatePath("/barcodes");
  revalidatePath("/catalog");
  revalidatePath("/dashboard");
  revalidatePath("/settlements");

  return {
    ok: true,
    message: `${d.returnType} processed for ${d.barcode} (${d.quantity} unit(s))${
      res.credit_note_npr ? ` • Credit Note Rs. ${res.credit_note_npr}` : ""
    }.`,
  };
}

export async function verifyBarcodeForensicsAction(
  rawInput: string
): Promise<BarcodeForensicsResult> {
  await requireErpSession([
    "SUPER_ADMIN",
    "SHOWROOM_ADMIN",
    "DISPATCH_OFFICER",
    "PROVINCE_MANAGER",
    "SHOPKEEPER",
    "SUB_DEALER",
  ]);

  const scannedCode = extractBarcodeString(rawInput);
  if (!scannedCode) {
    return {
      ok: false,
      error: "Enter or scan a valid barcode.",
      scannedCode: "",
      hmacValid: false,
      expectedHmac: null,
      barcode: null,
      product: null,
      holderOrg: null,
      parentCarton: null,
      manifests: [],
      sales: [],
      ledgerEvents: [],
    };
  }

  const supabase = await createSupabaseServerClient();

  const { data: barcode } = await supabase
    .from("barcode_registry")
    .select("*")
    .eq("barcode_string", scannedCode)
    .maybeSingle();

  // Compute server HMAC on prefix (SRA-PROV-BATCH-SKU-UNIT)
  const parts = scannedCode.split("-");
  let expectedHmac: string | null = null;
  let hmacValid = false;
  if (parts.length >= 6) {
    const rawBase = parts.slice(0, -1).join("-");
    const providedChecksum = parts[parts.length - 1];
    const { data: hmacRes } = await supabase.rpc("compute_barcode_hmac", {
      p_payload: rawBase,
    });
    if (typeof hmacRes === "string") {
      expectedHmac = hmacRes;
      hmacValid =
        Boolean(barcode) &&
        hmacRes.toUpperCase() === providedChecksum.toUpperCase() &&
        barcode!.hmac_checksum.toUpperCase() === hmacRes.toUpperCase();
    }
  }

  if (!barcode) {
    return {
      ok: false,
      error: `Barcode ${scannedCode} was not found in your visible registry.`,
      scannedCode,
      hmacValid: false,
      expectedHmac,
      barcode: null,
      product: null,
      holderOrg: null,
      parentCarton: null,
      manifests: [],
      sales: [],
      ledgerEvents: [],
    };
  }

  const [
    { data: orgs },
    { data: product },
    { data: parentCarton },
    { data: manifestItems },
    { data: saleItems },
    { data: ledgerRows },
  ] = await Promise.all([
    supabase.from("organizations").select("*"),
    barcode.product_id
      ? supabase.from("products").select("*").eq("id", barcode.product_id).maybeSingle()
      : Promise.resolve({ data: null }),
    barcode.parent_pack_barcode_id
      ? supabase
          .from("barcode_registry")
          .select("*")
          .eq("id", barcode.parent_pack_barcode_id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    supabase
      .from("dispatch_manifest_items")
      .select("*")
      .eq("barcode_id", barcode.id)
      .order("created_at", { ascending: true }),
    supabase
      .from("sales_transaction_items")
      .select("*")
      .eq("barcode_id", barcode.id)
      .order("created_at", { ascending: true }),
    supabase
      .from("inventory_ledger_events")
      .select("*")
      .eq("barcode_id", barcode.id)
      .order("server_timestamp", { ascending: true }),
  ]);

  const orgMap = new Map((orgs ?? []).map((o) => [o.id, o]));
  const manifestIds = (manifestItems ?? []).map((i) => i.manifest_id);
  const txIds = (saleItems ?? []).map((i) => i.transaction_id);

  const [{ data: manifests }, { data: transactions }] = await Promise.all([
    manifestIds.length > 0
      ? supabase.from("dispatch_manifests").select("*").in("id", manifestIds)
      : Promise.resolve({ data: [] as DispatchManifestRow[] }),
    txIds.length > 0
      ? supabase.from("sales_transactions").select("*").in("id", txIds)
      : Promise.resolve({ data: [] as SalesTransactionRow[] }),
  ]);

  const manifestMap = new Map((manifests ?? []).map((m) => [m.id, m]));
  const txMap = new Map((transactions ?? []).map((t) => [t.id, t]));

  return {
    ok: true,
    scannedCode,
    hmacValid,
    expectedHmac,
    barcode,
    product: product ?? null,
    holderOrg: orgMap.get(barcode.current_holder_org_id) ?? null,
    parentCarton: parentCarton ?? null,
    manifests: (manifestItems ?? [])
      .map((item) => {
        const m = manifestMap.get(item.manifest_id);
        if (!m) return null;
        return {
          manifest: m,
          fromOrgName: orgMap.get(m.from_org_id)?.name ?? m.from_org_id,
          toOrgName: orgMap.get(m.to_org_id)?.name ?? m.to_org_id,
          dispatchedQty: item.dispatched_qty,
          receivedQty: item.received_qty,
          damagedQty: item.damaged_qty,
          shortQty: item.short_qty,
          unitPrice: Number(item.unit_price),
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null),
    sales: (saleItems ?? [])
      .map((item) => {
        const tx = txMap.get(item.transaction_id);
        if (!tx) return null;
        return {
          tx,
          sellerOrgName: orgMap.get(tx.seller_org_id)?.name ?? tx.seller_org_id,
          quantity: item.quantity,
          soldUnitPrice: Number(item.sold_unit_price),
          autoReceived: item.auto_received_on_sale,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null),
    ledgerEvents: (ledgerRows ?? []).map((ev) => ({
      ...ev,
      orgName: orgMap.get(ev.org_id)?.name ?? ev.org_id,
      counterpartyOrgName: ev.counterparty_org_id
        ? (orgMap.get(ev.counterparty_org_id)?.name ?? ev.counterparty_org_id)
        : null,
    })),
  };
}
