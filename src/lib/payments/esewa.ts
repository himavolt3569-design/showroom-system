import crypto from "node:crypto";
import type { ErpSessionContext } from "@/lib/auth/session";
import type { OrganizationRow, PaymentMethod } from "@/types/database";

export type EsewaEnvironment = "sandbox" | "production";

export interface EsewaConfig {
  configured: boolean;
  env: EsewaEnvironment;
  productCode: string | null;
  secretKey: string | null;
  formUrl: string;
  statusUrl: string;
}

export interface EsewaSignInput {
  totalAmount: number | string;
  transactionUuid: string;
  productCode: string;
  secretKey?: string;
}

export interface EsewaCallbackVerificationResult {
  valid: boolean;
  signatureValid: boolean;
  isComplete: boolean;
  status: string | null;
  transactionUuid: string | null;
  transactionCode: string | null;
  productCode: string | null;
  totalAmount: number | null;
  rawPayload: Record<string, unknown> | null;
  error?: string;
}

export interface EsewaStatusVerificationResult {
  verified: boolean;
  status: string;
  refId: string | null;
  totalAmount: number | null;
  raw: unknown;
  error?: string;
}

const ESEWA_ENDPOINTS: Record<
  EsewaEnvironment,
  { formUrl: string; statusUrl: string }
> = {
  sandbox: {
    formUrl: "https://rc-epay.esewa.com.np/api/epay/main/v2/form",
    statusUrl: "https://rc.esewa.com.np/api/epay/transaction/status/",
  },
  production: {
    formUrl: "https://epay.esewa.com.np/api/epay/main/v2/form",
    statusUrl: "https://epay.esewa.com.np/api/epay/transaction/status/",
  },
};

export function getEsewaConfig(): EsewaConfig {
  const envRaw = process.env.ESEWA_ENV?.trim().toLowerCase();
  const env: EsewaEnvironment = envRaw === "sandbox" ? "sandbox" : "production";
  const productCode = process.env.ESEWA_MERCHANT_CODE?.trim() || null;
  const secretKey = process.env.ESEWA_SECRET_KEY?.trim() || null;
  const endpoints = ESEWA_ENDPOINTS[env];

  return {
    configured: Boolean(productCode && secretKey),
    env,
    productCode,
    secretKey,
    formUrl: endpoints.formUrl,
    statusUrl: endpoints.statusUrl,
  };
}

export function getPaymentAppOrigin(fallbackOrigin?: string | null): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (configured) {
    return configured.replace(/\/+$/, "");
  }
  const fallback = fallbackOrigin?.trim();
  if (fallback) {
    return fallback.replace(/\/+$/, "");
  }
  return "http://localhost:3000";
}

export function formatEsewaAmount(amount: number | string): string {
  const numeric =
    typeof amount === "string"
      ? Number(amount.replace(/,/g, "").trim())
      : amount;
  if (!Number.isFinite(numeric) || numeric <= 0) {
    throw new Error("eSewa payment amount must be greater than zero.");
  }
  return Number.isInteger(numeric) ? String(numeric) : numeric.toFixed(2);
}

/**
 * Generates an HMAC-SHA256 base64 signature matching eSewa ePay v2 spec:
 * `total_amount=<val>,transaction_uuid=<val>,product_code=<val>`
 */
export function signEsewaPayload(input: EsewaSignInput): string {
  const secretKey = input.secretKey?.trim() || getEsewaConfig().secretKey;
  if (!secretKey) {
    throw new Error(
      "eSewa secret key is not configured (set ESEWA_SECRET_KEY)."
    );
  }

  const totalAmountStr = String(input.totalAmount).trim();
  const transactionUuid = input.transactionUuid.trim();
  const productCode = input.productCode.trim();

  if (!totalAmountStr || !transactionUuid || !productCode) {
    throw new Error(
      "totalAmount, transactionUuid, and productCode are required for eSewa signing."
    );
  }

  const message = `total_amount=${totalAmountStr},transaction_uuid=${transactionUuid},product_code=${productCode}`;
  return crypto
    .createHmac("sha256", secretKey)
    .update(message, "utf8")
    .digest("base64");
}

function timingSafeEqualBase64(expected: string, actual: string): boolean {
  const expectedBuf = Buffer.from(expected, "utf8");
  const actualBuf = Buffer.from(actual, "utf8");
  if (expectedBuf.length !== actualBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(expectedBuf, actualBuf);
}

/**
 * Decodes and cryptographically verifies eSewa's Base64 `?data=...` callback payload.
 */
export function verifyEsewaCallbackPayload(
  encodedData: string,
  options?: { secretKey?: string }
): EsewaCallbackVerificationResult {
  const secretKey = options?.secretKey?.trim() || getEsewaConfig().secretKey;
  if (!secretKey) {
    return {
      valid: false,
      signatureValid: false,
      isComplete: false,
      status: null,
      transactionUuid: null,
      transactionCode: null,
      productCode: null,
      totalAmount: null,
      rawPayload: null,
      error: "eSewa secret key (ESEWA_SECRET_KEY) is not configured.",
    };
  }

  if (!encodedData || !encodedData.trim()) {
    return {
      valid: false,
      signatureValid: false,
      isComplete: false,
      status: null,
      transactionUuid: null,
      transactionCode: null,
      productCode: null,
      totalAmount: null,
      rawPayload: null,
      error: "Missing eSewa callback data payload.",
    };
  }

  let parsed: Record<string, unknown>;
  try {
    const normalizedBase64 = encodedData.trim().replace(/ /g, "+");
    const decodedJson = Buffer.from(normalizedBase64, "base64").toString("utf8");
    const raw = JSON.parse(decodedJson) as unknown;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      throw new Error("Decoded eSewa payload is not a JSON object.");
    }
    parsed = raw as Record<string, unknown>;
  } catch (err) {
    return {
      valid: false,
      signatureValid: false,
      isComplete: false,
      status: null,
      transactionUuid: null,
      transactionCode: null,
      productCode: null,
      totalAmount: null,
      rawPayload: null,
      error:
        err instanceof Error
          ? `Invalid eSewa base64 JSON payload: ${err.message}`
          : "Invalid eSewa callback payload.",
    };
  }

  const signedFieldNamesRaw =
    typeof parsed.signed_field_names === "string"
      ? parsed.signed_field_names
      : "";
  const actualSignature =
    typeof parsed.signature === "string" ? parsed.signature.trim() : "";

  const status =
    typeof parsed.status === "string" ? parsed.status.trim() : null;
  const transactionUuid =
    typeof parsed.transaction_uuid === "string"
      ? parsed.transaction_uuid.trim()
      : null;
  const transactionCode =
    typeof parsed.transaction_code === "string"
      ? parsed.transaction_code.trim()
      : null;
  const productCode =
    typeof parsed.product_code === "string" ? parsed.product_code.trim() : null;

  const numericAmount = Number(
    String(parsed.total_amount ?? "")
      .replace(/,/g, "")
      .trim()
  );
  const totalAmount = Number.isFinite(numericAmount) ? numericAmount : null;

  if (!signedFieldNamesRaw || !actualSignature) {
    return {
      valid: false,
      signatureValid: false,
      isComplete: status === "COMPLETE",
      status,
      transactionUuid,
      transactionCode,
      productCode,
      totalAmount,
      rawPayload: parsed,
      error: "eSewa callback payload missing signed_field_names or signature.",
    };
  }

  const signedFields = signedFieldNamesRaw
    .split(",")
    .map((f) => f.trim())
    .filter(Boolean);

  const requiredFields = ["total_amount", "transaction_uuid", "product_code"];
  const missingRequired = requiredFields.filter(
    (field) => !signedFields.includes(field)
  );
  if (missingRequired.length > 0) {
    return {
      valid: false,
      signatureValid: false,
      isComplete: false,
      status,
      transactionUuid,
      transactionCode,
      productCode,
      totalAmount,
      rawPayload: parsed,
      error: `eSewa signed_field_names missing required fields: ${missingRequired.join(", ")}`,
    };
  }

  const signedMessage = signedFields
    .map((field) => `${field}=${String(parsed[field] ?? "")}`)
    .join(",");

  const expectedSignature = crypto
    .createHmac("sha256", secretKey)
    .update(signedMessage, "utf8")
    .digest("base64");

  const signatureValid = timingSafeEqualBase64(
    expectedSignature,
    actualSignature
  );
  const isComplete = status === "COMPLETE";

  if (!signatureValid) {
    return {
      valid: false,
      signatureValid: false,
      isComplete,
      status,
      transactionUuid,
      transactionCode,
      productCode,
      totalAmount,
      rawPayload: parsed,
      error: "eSewa callback HMAC-SHA256 signature verification failed.",
    };
  }

  if (!isComplete) {
    return {
      valid: false,
      signatureValid: true,
      isComplete: false,
      status,
      transactionUuid,
      transactionCode,
      productCode,
      totalAmount,
      rawPayload: parsed,
      error: `eSewa transaction status is ${status ?? "UNKNOWN"} (expected COMPLETE).`,
    };
  }

  return {
    valid: true,
    signatureValid: true,
    isComplete: true,
    status,
    transactionUuid,
    transactionCode,
    productCode,
    totalAmount,
    rawPayload: parsed,
  };
}

/**
 * Server-to-server verification against eSewa's Transaction Status API.
 */
export async function verifyEsewaTransactionStatus(params: {
  totalAmount: number | string;
  transactionUuid: string;
  productCode?: string;
}): Promise<EsewaStatusVerificationResult> {
  const config = getEsewaConfig();
  const productCode = params.productCode?.trim() || config.productCode;

  if (!productCode) {
    return {
      verified: false,
      status: "UNCONFIGURED",
      refId: null,
      totalAmount: null,
      raw: null,
      error: "ESEWA_MERCHANT_CODE is not configured.",
    };
  }

  const normalizedAmount = String(params.totalAmount).replace(/,/g, "").trim();
  const url = new URL(config.statusUrl);
  url.searchParams.set("product_code", productCode);
  url.searchParams.set("total_amount", normalizedAmount);
  url.searchParams.set("transaction_uuid", params.transactionUuid.trim());

  try {
    const response = await fetch(url.toString(), {
      method: "GET",
      headers: {
        Accept: "application/json",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });

    const raw = (await response.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;

    if (!response.ok || !raw) {
      return {
        verified: false,
        status: "API_ERROR",
        refId: null,
        totalAmount: null,
        raw,
        error: `eSewa status verification returned HTTP ${response.status}.`,
      };
    }

    const status = typeof raw.status === "string" ? raw.status.trim() : "UNKNOWN";
    const refId =
      typeof raw.ref_id === "string"
        ? raw.ref_id.trim()
        : typeof raw.transaction_code === "string"
          ? raw.transaction_code.trim()
          : null;
    const rawUuid =
      typeof raw.transaction_uuid === "string"
        ? raw.transaction_uuid.trim()
        : null;
    const parsedAmount = Number(
      String(raw.total_amount ?? "")
        .replace(/,/g, "")
        .trim()
    );
    const verifiedAmount = Number.isFinite(parsedAmount) ? parsedAmount : null;

    const uuidMatches =
      !rawUuid || rawUuid === params.transactionUuid.trim();
    const verified = status === "COMPLETE" && uuidMatches;

    return {
      verified,
      status,
      refId,
      totalAmount: verifiedAmount,
      raw,
      error: verified
        ? undefined
        : !uuidMatches
          ? "eSewa status verification transaction_uuid mismatch."
          : `eSewa status API returned ${status}.`,
    };
  } catch (err) {
    return {
      verified: false,
      status: "NETWORK_ERROR",
      refId: null,
      totalAmount: null,
      raw: null,
      error:
        err instanceof Error
          ? `eSewa status check failed: ${err.message}`
          : "eSewa status check failed.",
    };
  }
}

/**
 * Resolves a safe callback base origin, ignoring untrusted external originUrl values.
 */
export function resolveSafeAppOrigin(
  requestOrigin: string,
  requestedOriginUrl?: string | null
): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (configured) {
    return configured.replace(/\/+$/, "");
  }

  if (requestedOriginUrl?.trim()) {
    try {
      const candidate = new URL(requestedOriginUrl.trim());
      const req = new URL(requestOrigin);
      if (candidate.origin === req.origin) {
        return candidate.origin;
      }
    } catch {
      // Ignore malformed originUrl and fall back to request origin
    }
  }

  return requestOrigin.replace(/\/+$/, "");
}

export async function authorizeGatewayOrgAccess(params: {
  session: ErpSessionContext;
  orgId: string;
  counterpartyOrgId?: string | null;
  purpose: "POS_SALE" | "SETTLEMENT_COLLECTION";
}): Promise<
  | {
      ok: true;
      org: OrganizationRow;
      counterpartyOrgId: string | null;
    }
  | { ok: false; status: number; error: string }
> {
  const { session, orgId, counterpartyOrgId, purpose } = params;

  if (session.role === "DISPATCH_OFFICER") {
    return {
      ok: false,
      status: 403,
      error: "Dispatch officers cannot initiate payment gateway transactions.",
    };
  }

  const { createSupabaseAdminClient } = await import("@/lib/supabase/admin");
  const admin = createSupabaseAdminClient();

  const { data: org, error: orgErr } = await admin
    .from("organizations")
    .select("*")
    .eq("id", orgId)
    .is("deleted_at", null)
    .eq("is_active", true)
    .maybeSingle();

  if (orgErr || !org) {
    return {
      ok: false,
      status: 404,
      error: "Selected organization was not found or is inactive.",
    };
  }

  if (session.role === "PROVINCE_MANAGER") {
    if (session.provinceId === null || org.province_id !== session.provinceId) {
      return {
        ok: false,
        status: 403,
        error: "Organization is outside your assigned province.",
      };
    }
  } else if (session.role === "SHOPKEEPER") {
    const allowed =
      org.id === session.orgId || org.parent_org_id === session.orgId;
    if (!allowed) {
      return {
        ok: false,
        status: 403,
        error: "You may only initiate payments for your shop or linked sub-dealers.",
      };
    }
  } else if (session.role === "SUB_DEALER") {
    if (org.id !== session.orgId) {
      return {
        ok: false,
        status: 403,
        error: "You may only initiate payments for your own organization.",
      };
    }
  }

  let resolvedCounterpartyId: string | null = counterpartyOrgId?.trim() || null;

  if (purpose === "POS_SALE") {
    resolvedCounterpartyId = null;
  } else if (purpose === "SETTLEMENT_COLLECTION") {
    const { validateSettlementCounterparty } = await import("@/lib/auth/tenant");
    const validation = await validateSettlementCounterparty({
      session,
      payerOrg: org,
      receiverOrgId: resolvedCounterpartyId,
      admin,
    });
    if (!validation.ok) {
      return {
        ok: false,
        status: 403,
        error: validation.error,
      };
    }
    resolvedCounterpartyId = validation.receiverOrgId;
  }

  return {
    ok: true,
    org,
    counterpartyOrgId: resolvedCounterpartyId,
  };
}

export async function getScopedGatewayOrgIds(
  session: ErpSessionContext
): Promise<string[] | undefined> {
  if (session.role === "SUPER_ADMIN" || session.role === "SHOWROOM_ADMIN") {
    return undefined;
  }

  const { createSupabaseAdminClient } = await import("@/lib/supabase/admin");
  const admin = createSupabaseAdminClient();

  if (session.role === "PROVINCE_MANAGER") {
    if (session.provinceId === null) return [session.orgId];
    const { data } = await admin
      .from("organizations")
      .select("id")
      .eq("province_id", session.provinceId)
      .is("deleted_at", null);
    const ids = (data ?? []).map((o) => o.id);
    return ids.length > 0 ? ids : [session.orgId];
  }

  if (session.role === "SHOPKEEPER") {
    const { data } = await admin
      .from("organizations")
      .select("id")
      .or(`id.eq.${session.orgId},parent_org_id.eq.${session.orgId}`)
      .is("deleted_at", null);
    const ids = (data ?? []).map((o) => o.id);
    return ids.length > 0 ? ids : [session.orgId];
  }

  return [session.orgId];
}

export async function recordAndVerifyGatewaySettlement(params: {
  idempotencyKey: string;
  payerOrgId: string;
  receiverOrgId: string | null;
  amount: number;
  paymentMethod: PaymentMethod;
  referenceNumber: string;
  bankName: string;
  notes: string;
  autoVerify: boolean;
}): Promise<{
  ok: boolean;
  collectionId?: string;
  collectionNumber?: string;
  verified?: boolean;
  error?: string;
}> {
  const { createSupabaseAdminClient } = await import("@/lib/supabase/admin");
  const admin = createSupabaseAdminClient();

  let receiverId = params.receiverOrgId;
  if (!receiverId) {
    const { data: hqOrg } = await admin
      .from("organizations")
      .select("id")
      .eq("org_type", "SHOWROOM_HQ")
      .is("deleted_at", null)
      .eq("is_active", true)
      .limit(1)
      .maybeSingle();
    receiverId = hqOrg?.id ?? null;
  }

  if (!receiverId) {
    return {
      ok: false,
      error: "Receiving organization could not be resolved for settlement posting.",
    };
  }

  const { data: recData, error: recError } = await admin.rpc(
    "record_payment_collection",
    {
      p_idempotency_key: params.idempotencyKey,
      p_payer_org_id: params.payerOrgId,
      p_receiver_org_id: receiverId,
      p_amount: params.amount,
      p_payment_method: params.paymentMethod,
      p_reference_number: params.referenceNumber,
      p_bank_name: params.bankName,
      p_cheque_date: null,
      p_notes: params.notes,
    }
  );

  if (recError) {
    return { ok: false, error: recError.message };
  }

  const rec = (recData ?? {}) as {
    collection_id?: string;
    collection_number?: string;
    verification_status?: string;
  };

  let verified = rec.verification_status === "VERIFIED";

  if (
    params.autoVerify &&
    rec.collection_id &&
    rec.verification_status === "PENDING_VERIFICATION"
  ) {
    const { error: verError } = await admin.rpc("verify_payment_collection", {
      p_collection_id: rec.collection_id,
      p_decision: "VERIFIED",
      p_rejection_reason: null,
    });

    if (verError) {
      return {
        ok: false,
        collectionId: rec.collection_id,
        collectionNumber: rec.collection_number,
        verified: false,
        error: verError.message,
      };
    }
    verified = true;
  }

  try {
    const { revalidatePath } = await import("next/cache");
    revalidatePath("/settlements");
    revalidatePath("/dashboard");
  } catch {
    // Ignore when executed outside Next.js request context
  }

  return {
    ok: true,
    collectionId: rec.collection_id,
    collectionNumber: rec.collection_number,
    verified,
  };
}
