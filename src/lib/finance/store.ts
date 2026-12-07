import { createHash, randomUUID } from "node:crypto";
import {
  isMissingColumnError,
  isUniqueViolationError,
} from "@/lib/auth/tenant";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import type {
  ExpenseCategory,
  Json,
  PaymentGatewayProvider,
  PaymentGatewayStatus,
  PaymentGatewayTransactionRow,
  PaymentMethod,
  ShopExpenseRow,
  ShopPaymentProfileRow,
} from "@/types/database";

/**
 * Server-only finance & payment gateway persistence store.
 * Never import this file into Client Components.
 *
 * Queries native PostgreSQL tables (`shop_expenses`, `shop_payment_profiles`,
 * `payment_gateway_transactions`) first; if a migration has not yet been applied
 * (PostgREST PGRST205 / Postgres 42P01), transparently reads and writes JSON
 * objects in the private Supabase Storage bucket `erp-finance-store`.
 */

const FINANCE_BUCKET = "erp-finance-store";
let bucketReadyPromise: Promise<void> | null = null;

export interface InsertShopExpenseInput {
  org_id: string;
  category: ExpenseCategory;
  amount: number;
  payment_method: PaymentMethod;
  description: string;
  reference_number?: string | null;
  idempotency_key?: string | null;
  incurred_at?: string;
  recorded_by?: string | null;
}

export interface UpsertShopPaymentProfileInput {
  org_id: string;
  merchant_display_name?: string | null;
  esewa_id?: string | null;
  khalti_id?: string | null;
  fonepay_merchant_id?: string | null;
  bank_name?: string | null;
  bank_account_name?: string | null;
  bank_account_number?: string | null;
  bank_branch?: string | null;
  qr_note?: string | null;
}

export interface CreateGatewayTransactionInput {
  provider: PaymentGatewayProvider;
  purpose: "POS_SALE" | "SETTLEMENT_COLLECTION";
  org_id: string;
  counterparty_org_id?: string | null;
  reference_id?: string | null;
  idempotency_key?: string | null;
  transaction_uuid: string;
  gateway_ref_id?: string | null;
  amount: number;
  status?: PaymentGatewayStatus;
  raw_response?: Json;
  initiated_by?: string | null;
}

export interface UpdateGatewayTransactionPatch {
  gateway_ref_id?: string | null;
  reference_id?: string | null;
  status?: PaymentGatewayStatus;
  raw_response?: Json;
}

function isMissingTableError(error: {
  code?: string | null;
  message?: string | null;
  details?: string | null;
} | null): boolean {
  if (!error) return false;
  const code = (error.code ?? "").toUpperCase();
  const msg = `${error.message ?? ""} ${error.details ?? ""}`.toLowerCase();
  return (
    code === "42P01" ||
    code === "PGRST205" ||
    msg.includes("could not find the table") ||
    msg.includes("does not exist")
  );
}

function safeSegment(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, "_");
}

function hashIdempotencySegment(key: string): string {
  return createHash("sha256").update(key, "utf8").digest("hex").slice(0, 32);
}

async function ensureFinanceBucket(): Promise<void> {
  if (!bucketReadyPromise) {
    bucketReadyPromise = (async () => {
      const admin = createSupabaseAdminClient();
      const { data: existing, error: getErr } = await admin.storage.getBucket(
        FINANCE_BUCKET
      );
      if (existing && !getErr) return;

      const { error: createErr } = await admin.storage.createBucket(
        FINANCE_BUCKET,
        { public: false }
      );
      if (
        createErr &&
        !createErr.message.toLowerCase().includes("already exists") &&
        !createErr.message.toLowerCase().includes("duplicate")
      ) {
        bucketReadyPromise = null;
        throw new Error(
          `Failed to initialize finance storage bucket: ${createErr.message}`
        );
      }
    })();
  }
  return bucketReadyPromise;
}

async function readStorageJson<T>(path: string): Promise<T | null> {
  await ensureFinanceBucket();
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.storage.from(FINANCE_BUCKET).download(path);
  if (error || !data) {
    return null;
  }
  const text = await data.text();
  if (!text.trim()) return null;
  return JSON.parse(text) as T;
}

async function writeStorageJson(path: string, payload: unknown): Promise<void> {
  await ensureFinanceBucket();
  const admin = createSupabaseAdminClient();
  const body = JSON.stringify(payload);
  const { error } = await admin.storage
    .from(FINANCE_BUCKET)
    .upload(path, body, {
      contentType: "application/json",
      upsert: true,
    });

  if (error) {
    throw new Error(`Finance storage write failed (${path}): ${error.message}`);
  }
}

async function listStoragePaths(prefix: string): Promise<string[]> {
  await ensureFinanceBucket();
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.storage
    .from(FINANCE_BUCKET)
    .list(prefix, { limit: 1000, sortBy: { column: "updated_at", order: "desc" } });

  if (error || !data) return [];
  return data
    .filter((item) => item.name.endsWith(".json"))
    .map((item) => `${prefix}/${item.name}`);
}

function normalizeExpenseRow(row: ShopExpenseRow): ShopExpenseRow {
  return {
    ...row,
    amount: Number(row.amount),
  };
}

function normalizeProfileRow(
  row: ShopPaymentProfileRow
): ShopPaymentProfileRow {
  return {
    org_id: row.org_id,
    merchant_display_name: row.merchant_display_name ?? null,
    esewa_id: row.esewa_id ?? null,
    khalti_id: row.khalti_id ?? null,
    fonepay_merchant_id: row.fonepay_merchant_id ?? null,
    bank_name: row.bank_name ?? null,
    bank_account_name: row.bank_account_name ?? null,
    bank_account_number: row.bank_account_number ?? null,
    bank_branch: row.bank_branch ?? null,
    qr_note: row.qr_note ?? null,
    updated_at: row.updated_at,
  };
}

function normalizeGatewayRow(
  row: PaymentGatewayTransactionRow
): PaymentGatewayTransactionRow {
  return {
    ...row,
    amount: Number(row.amount),
    raw_response: row.raw_response ?? {},
  };
}

// ----------------------------------------------------------------------------
// Shop Operating Expenses (with Tenant-Scoped Idempotency)
// ----------------------------------------------------------------------------
export async function listShopExpenses(
  orgIds?: string[]
): Promise<ShopExpenseRow[]> {
  if (orgIds && orgIds.length === 0) return [];

  const admin = createSupabaseAdminClient();
  let query = admin
    .from("shop_expenses")
    .select("*")
    .order("incurred_at", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(500);

  if (orgIds && orgIds.length > 0) {
    query = query.in("org_id", orgIds);
  }

  const { data, error } = await query;
  if (!error) {
    return (data ?? []).map(normalizeExpenseRow);
  }
  if (!isMissingTableError(error)) {
    throw new Error(`Failed to list shop expenses: ${error.message}`);
  }

  const paths = orgIds
    ? orgIds.map((id) => `expenses/${safeSegment(id)}.json`)
    : await listStoragePaths("expenses");

  const chunks = await Promise.all(
    paths.map((p) => readStorageJson<ShopExpenseRow[]>(p))
  );

  return chunks
    .flatMap((rows) => rows ?? [])
    .map(normalizeExpenseRow)
    .sort((a, b) => b.incurred_at.localeCompare(a.incurred_at));
}

export async function insertShopExpenseIdempotent(
  input: InsertShopExpenseInput
): Promise<{ row: ShopExpenseRow; idempotentReplay: boolean }> {
  const admin = createSupabaseAdminClient();
  const incurredAt = input.incurred_at || new Date().toISOString();
  const idemKey = input.idempotency_key?.trim() || null;

  const basePayload = {
    org_id: input.org_id,
    category: input.category,
    amount: Number(input.amount),
    payment_method: input.payment_method,
    description: input.description,
    reference_number: input.reference_number ?? null,
    incurred_at: incurredAt,
    recorded_by: input.recorded_by ?? null,
  };

  if (idemKey) {
    const { data: existingDb, error: lookupErr } = await admin
      .from("shop_expenses")
      .select("*")
      .eq("org_id", input.org_id)
      .eq("idempotency_key", idemKey)
      .maybeSingle();

    if (!lookupErr && existingDb) {
      return {
        row: normalizeExpenseRow(existingDb),
        idempotentReplay: true,
      };
    }
  }

  const insertPayload = idemKey
    ? { ...basePayload, idempotency_key: idemKey }
    : basePayload;

  let { data, error } = await admin
    .from("shop_expenses")
    .insert(insertPayload)
    .select("*")
    .single();

  if (error && isUniqueViolationError(error) && idemKey) {
    const { data: raceRow } = await admin
      .from("shop_expenses")
      .select("*")
      .eq("org_id", input.org_id)
      .eq("idempotency_key", idemKey)
      .maybeSingle();
    if (raceRow) {
      return {
        row: normalizeExpenseRow(raceRow),
        idempotentReplay: true,
      };
    }
  }

  if (error && !isMissingTableError(error) && isMissingColumnError(error)) {
    const retry = await admin
      .from("shop_expenses")
      .insert(basePayload)
      .select("*")
      .single();
    data = retry.data;
    error = retry.error;
  }

  if (!error && data) {
    return {
      row: normalizeExpenseRow(data),
      idempotentReplay: false,
    };
  }
  if (!isMissingTableError(error)) {
    throw new Error(
      `Failed to insert shop expense: ${error?.message ?? "Unknown error"}`
    );
  }

  const path = `expenses/${safeSegment(input.org_id)}.json`;
  const existing = (await readStorageJson<ShopExpenseRow[]>(path)) ?? [];
  if (idemKey) {
    const dup = existing.find((r) => r.idempotency_key === idemKey);
    if (dup) {
      return {
        row: normalizeExpenseRow(dup),
        idempotentReplay: true,
      };
    }
  }

  const created: ShopExpenseRow = {
    id: randomUUID(),
    ...basePayload,
    idempotency_key: idemKey,
    created_at: new Date().toISOString(),
  };

  await writeStorageJson(path, [created, ...existing]);
  return { row: created, idempotentReplay: false };
}

export async function insertShopExpense(
  input: InsertShopExpenseInput
): Promise<ShopExpenseRow> {
  const { row } = await insertShopExpenseIdempotent(input);
  return row;
}

export async function removeShopExpense(
  expenseId: string,
  orgId?: string
): Promise<boolean> {
  const admin = createSupabaseAdminClient();
  let query = admin.from("shop_expenses").delete().eq("id", expenseId);
  if (orgId) {
    query = query.eq("org_id", orgId);
  }

  const { data, error } = await query.select("id");
  if (!error) {
    return (data ?? []).length > 0;
  }
  if (!isMissingTableError(error)) {
    throw new Error(`Failed to remove shop expense: ${error.message}`);
  }

  const paths = orgId
    ? [`expenses/${safeSegment(orgId)}.json`]
    : await listStoragePaths("expenses");

  for (const path of paths) {
    const rows = await readStorageJson<ShopExpenseRow[]>(path);
    if (!rows || rows.length === 0) continue;
    const filtered = rows.filter((r) => r.id !== expenseId);
    if (filtered.length !== rows.length) {
      await writeStorageJson(path, filtered);
      return true;
    }
  }
  return false;
}

// ----------------------------------------------------------------------------
// Shop Merchant Payment Profiles (eSewa / Khalti / Fonepay / Bank QR)
// ----------------------------------------------------------------------------
export async function getShopPaymentProfile(
  orgId: string
): Promise<ShopPaymentProfileRow | null> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin
    .from("shop_payment_profiles")
    .select("*")
    .eq("org_id", orgId)
    .maybeSingle();

  if (!error) {
    return data ? normalizeProfileRow(data) : null;
  }
  if (!isMissingTableError(error)) {
    throw new Error(`Failed to load shop payment profile: ${error.message}`);
  }

  const row = await readStorageJson<ShopPaymentProfileRow>(
    `profiles/${safeSegment(orgId)}.json`
  );
  return row ? normalizeProfileRow(row) : null;
}

export async function listShopPaymentProfiles(
  orgIds?: string[]
): Promise<ShopPaymentProfileRow[]> {
  if (orgIds && orgIds.length === 0) return [];

  const admin = createSupabaseAdminClient();
  let query = admin
    .from("shop_payment_profiles")
    .select("*")
    .order("updated_at", { ascending: false });

  if (orgIds && orgIds.length > 0) {
    query = query.in("org_id", orgIds);
  }

  const { data, error } = await query;
  if (!error) {
    return (data ?? []).map(normalizeProfileRow);
  }
  if (!isMissingTableError(error)) {
    throw new Error(`Failed to list shop payment profiles: ${error.message}`);
  }

  const paths = orgIds
    ? orgIds.map((id) => `profiles/${safeSegment(id)}.json`)
    : await listStoragePaths("profiles");

  const rows = await Promise.all(
    paths.map((p) => readStorageJson<ShopPaymentProfileRow>(p))
  );
  return rows
    .filter((r): r is ShopPaymentProfileRow => r !== null)
    .map(normalizeProfileRow);
}

export async function upsertShopPaymentProfile(
  profile: UpsertShopPaymentProfileInput
): Promise<ShopPaymentProfileRow> {
  const admin = createSupabaseAdminClient();
  const normalized: ShopPaymentProfileRow = {
    org_id: profile.org_id,
    merchant_display_name: profile.merchant_display_name ?? null,
    esewa_id: profile.esewa_id ?? null,
    khalti_id: profile.khalti_id ?? null,
    fonepay_merchant_id: profile.fonepay_merchant_id ?? null,
    bank_name: profile.bank_name ?? null,
    bank_account_name: profile.bank_account_name ?? null,
    bank_account_number: profile.bank_account_number ?? null,
    bank_branch: profile.bank_branch ?? null,
    qr_note: profile.qr_note ?? null,
    updated_at: new Date().toISOString(),
  };

  const { data, error } = await admin
    .from("shop_payment_profiles")
    .upsert(normalized, { onConflict: "org_id" })
    .select("*")
    .single();

  if (!error && data) {
    return normalizeProfileRow(data);
  }
  if (!isMissingTableError(error)) {
    throw new Error(
      `Failed to save shop payment profile: ${error?.message ?? "Unknown error"}`
    );
  }

  await writeStorageJson(
    `profiles/${safeSegment(profile.org_id)}.json`,
    normalized
  );
  return normalized;
}

// ----------------------------------------------------------------------------
// Payment Gateway Transactions (with Tenant-Scoped Idempotency)
// ----------------------------------------------------------------------------
function gatewayIdemPath(orgId: string, idemKey: string): string {
  return `gateway-idem/${safeSegment(orgId)}_${hashIdempotencySegment(idemKey)}.json`;
}

export async function getGatewayTransactionByIdempotencyKey(
  orgId: string,
  idempotencyKey: string
): Promise<PaymentGatewayTransactionRow | null> {
  const idemKey = idempotencyKey.trim();
  if (!idemKey) return null;

  const admin = createSupabaseAdminClient();
  const { data, error } = await admin
    .from("payment_gateway_transactions")
    .select("*")
    .eq("org_id", orgId)
    .eq("idempotency_key", idemKey)
    .maybeSingle();

  if (!error) {
    return data ? normalizeGatewayRow(data) : null;
  }

  if (!isMissingTableError(error) && !isMissingColumnError(error)) {
    throw new Error(
      `Failed to lookup gateway idempotency key: ${error.message}`
    );
  }

  const pointer = await readStorageJson<{ transaction_uuid?: string }>(
    gatewayIdemPath(orgId, idemKey)
  );
  if (pointer?.transaction_uuid) {
    const existing = await getGatewayTransactionByUuid(pointer.transaction_uuid);
    if (existing && existing.org_id === orgId) {
      return existing;
    }
  }
  return null;
}

export async function createGatewayTransactionIdempotent(
  input: CreateGatewayTransactionInput
): Promise<{
  row: PaymentGatewayTransactionRow;
  idempotentReplay: boolean;
}> {
  const admin = createSupabaseAdminClient();
  const nowIso = new Date().toISOString();
  const idemKey = input.idempotency_key?.trim() || null;

  if (idemKey) {
    const existing = await getGatewayTransactionByIdempotencyKey(
      input.org_id,
      idemKey
    );
    if (existing) {
      return { row: existing, idempotentReplay: true };
    }
  }

  const rawRespObj =
    input.raw_response &&
    typeof input.raw_response === "object" &&
    !Array.isArray(input.raw_response)
      ? (input.raw_response as Record<string, Json | undefined>)
      : {};

  const basePayload = {
    provider: input.provider,
    purpose: input.purpose,
    org_id: input.org_id,
    counterparty_org_id: input.counterparty_org_id ?? null,
    reference_id: input.reference_id ?? null,
    transaction_uuid: input.transaction_uuid,
    gateway_ref_id: input.gateway_ref_id ?? null,
    amount: Number(input.amount),
    status: input.status ?? ("INITIATED" as PaymentGatewayStatus),
    raw_response: idemKey
      ? ({ ...rawRespObj, _idempotency_key: idemKey } as Json)
      : (rawRespObj as Json),
    initiated_by: input.initiated_by ?? null,
  };

  const insertPayload = idemKey
    ? { ...basePayload, idempotency_key: idemKey }
    : basePayload;

  let { data, error } = await admin
    .from("payment_gateway_transactions")
    .insert(insertPayload)
    .select("*")
    .single();

  if (error && isUniqueViolationError(error) && idemKey) {
    const raceRow = await getGatewayTransactionByIdempotencyKey(
      input.org_id,
      idemKey
    );
    if (raceRow) {
      return { row: raceRow, idempotentReplay: true };
    }
  }

  if (error && !isMissingTableError(error) && isMissingColumnError(error)) {
    const retry = await admin
      .from("payment_gateway_transactions")
      .insert(basePayload)
      .select("*")
      .single();
    data = retry.data;
    error = retry.error;
  }

  if (!error && data) {
    if (idemKey) {
      await writeStorageJson(gatewayIdemPath(input.org_id, idemKey), {
        transaction_uuid: data.transaction_uuid,
      }).catch(() => undefined);
    }
    return { row: normalizeGatewayRow(data), idempotentReplay: false };
  }
  if (!isMissingTableError(error)) {
    throw new Error(
      `Failed to create payment gateway transaction: ${error?.message ?? "Unknown error"}`
    );
  }

  const created: PaymentGatewayTransactionRow = {
    id: randomUUID(),
    ...basePayload,
    idempotency_key: idemKey,
    created_at: nowIso,
    updated_at: nowIso,
  };

  await writeStorageJson(
    `gateway-tx/${safeSegment(input.transaction_uuid)}.json`,
    created
  );
  if (idemKey) {
    await writeStorageJson(gatewayIdemPath(input.org_id, idemKey), {
      transaction_uuid: created.transaction_uuid,
    });
  }
  return { row: created, idempotentReplay: false };
}

export async function createGatewayTransaction(
  input: CreateGatewayTransactionInput
): Promise<PaymentGatewayTransactionRow> {
  const { row } = await createGatewayTransactionIdempotent(input);
  return row;
}

export async function getGatewayTransactionByUuid(
  transactionUuid: string
): Promise<PaymentGatewayTransactionRow | null> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin
    .from("payment_gateway_transactions")
    .select("*")
    .eq("transaction_uuid", transactionUuid)
    .maybeSingle();

  if (!error) {
    return data ? normalizeGatewayRow(data) : null;
  }
  if (!isMissingTableError(error)) {
    throw new Error(
      `Failed to look up payment gateway transaction: ${error.message}`
    );
  }

  const row = await readStorageJson<PaymentGatewayTransactionRow>(
    `gateway-tx/${safeSegment(transactionUuid)}.json`
  );
  return row ? normalizeGatewayRow(row) : null;
}

export async function updateGatewayTransaction(
  transactionUuid: string,
  patch: UpdateGatewayTransactionPatch
): Promise<PaymentGatewayTransactionRow | null> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin
    .from("payment_gateway_transactions")
    .update({
      ...(patch.gateway_ref_id !== undefined
        ? { gateway_ref_id: patch.gateway_ref_id }
        : {}),
      ...(patch.reference_id !== undefined
        ? { reference_id: patch.reference_id }
        : {}),
      ...(patch.status !== undefined ? { status: patch.status } : {}),
      ...(patch.raw_response !== undefined
        ? { raw_response: patch.raw_response }
        : {}),
      updated_at: new Date().toISOString(),
    })
    .eq("transaction_uuid", transactionUuid)
    .select("*")
    .maybeSingle();

  if (!error) {
    return data ? normalizeGatewayRow(data) : null;
  }
  if (!isMissingTableError(error)) {
    throw new Error(
      `Failed to update payment gateway transaction: ${error.message}`
    );
  }

  const path = `gateway-tx/${safeSegment(transactionUuid)}.json`;
  const existing = await readStorageJson<PaymentGatewayTransactionRow>(path);
  if (!existing) return null;

  const updated: PaymentGatewayTransactionRow = {
    ...existing,
    ...(patch.gateway_ref_id !== undefined
      ? { gateway_ref_id: patch.gateway_ref_id }
      : {}),
    ...(patch.reference_id !== undefined
      ? { reference_id: patch.reference_id }
      : {}),
    ...(patch.status !== undefined ? { status: patch.status } : {}),
    ...(patch.raw_response !== undefined
      ? { raw_response: patch.raw_response }
      : {}),
    updated_at: new Date().toISOString(),
  };

  await writeStorageJson(path, updated);
  return normalizeGatewayRow(updated);
}

export async function listGatewayTransactions(
  orgIds?: string[]
): Promise<PaymentGatewayTransactionRow[]> {
  if (orgIds && orgIds.length === 0) return [];

  const admin = createSupabaseAdminClient();
  let query = admin
    .from("payment_gateway_transactions")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(200);

  if (orgIds && orgIds.length > 0) {
    const joined = orgIds.join(",");
    query = query.or(
      `org_id.in.(${joined}),counterparty_org_id.in.(${joined})`
    );
  }

  const { data, error } = await query;
  if (!error) {
    return (data ?? []).map(normalizeGatewayRow);
  }
  if (!isMissingTableError(error)) {
    throw new Error(
      `Failed to list payment gateway transactions: ${error.message}`
    );
  }

  const paths = await listStoragePaths("gateway-tx");
  const rows = await Promise.all(
    paths.slice(0, 200).map((p) => readStorageJson<PaymentGatewayTransactionRow>(p))
  );

  const allowed = orgIds ? new Set(orgIds) : null;
  return rows
    .filter((r): r is PaymentGatewayTransactionRow => {
      if (!r) return false;
      if (!allowed) return true;
      return (
        allowed.has(r.org_id) ||
        (r.counterparty_org_id !== null && allowed.has(r.counterparty_org_id))
      );
    })
    .map(normalizeGatewayRow)
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
}
