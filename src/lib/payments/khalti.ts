export type KhaltiEnvironment = "sandbox" | "production";

export interface KhaltiConfig {
  configured: boolean;
  env: KhaltiEnvironment;
  secretKey: string | null;
  baseUrl: string;
}

export interface KhaltiCustomerInfo {
  name?: string;
  email?: string;
  phone?: string;
}

export interface KhaltiInitiateInput {
  returnUrl: string;
  websiteUrl: string;
  amountPaisa: number;
  purchaseOrderId: string;
  purchaseOrderName: string;
  customerInfo?: KhaltiCustomerInfo;
  secretKey?: string;
}

export type KhaltiInitiateResult =
  | {
      ok: true;
      pidx: string;
      paymentUrl: string;
      expiresAt: string | null;
      expiresIn: number | null;
      raw: unknown;
    }
  | {
      ok: false;
      error: string;
      statusCode?: number;
      raw?: unknown;
    };

export interface KhaltiLookupResult {
  verified: boolean;
  status: string;
  pidx: string;
  totalAmountPaisa: number | null;
  transactionId: string | null;
  feePaisa: number | null;
  refunded: boolean;
  raw: unknown;
  error?: string;
}

const KHALTI_BASE_URLS: Record<KhaltiEnvironment, string> = {
  sandbox: "https://dev.khalti.com/api/v2",
  production: "https://khalti.com/api/v2",
};

export function getKhaltiConfig(): KhaltiConfig {
  const envRaw = process.env.KHALTI_ENV?.trim().toLowerCase();
  const env: KhaltiEnvironment = envRaw === "sandbox" ? "sandbox" : "production";
  const secretKey = process.env.KHALTI_SECRET_KEY?.trim() || null;

  return {
    configured: Boolean(secretKey),
    env,
    secretKey,
    baseUrl: KHALTI_BASE_URLS[env],
  };
}

/**
 * Initiates a Khalti ePayment v2 (KPG-2) checkout session server-side.
 * Amount must be provided in paisa (1 NPR = 100 paisa).
 */
export async function initiateKhaltiPayment(
  input: KhaltiInitiateInput
): Promise<KhaltiInitiateResult> {
  const config = getKhaltiConfig();
  const secretKey = input.secretKey?.trim() || config.secretKey;

  if (!secretKey) {
    return {
      ok: false,
      error:
        "Khalti gateway is not configured (missing KHALTI_SECRET_KEY environment variable).",
    };
  }

  const amountPaisa = Math.round(input.amountPaisa);
  if (!Number.isFinite(amountPaisa) || amountPaisa <= 0) {
    return {
      ok: false,
      error: "Khalti payment amount in paisa must be greater than zero.",
    };
  }

  const payload: Record<string, unknown> = {
    return_url: input.returnUrl,
    website_url: input.websiteUrl,
    amount: amountPaisa,
    purchase_order_id: input.purchaseOrderId,
    purchase_order_name: input.purchaseOrderName,
  };

  if (input.customerInfo) {
    const cleanedInfo: Record<string, string> = {};
    if (input.customerInfo.name?.trim()) {
      cleanedInfo.name = input.customerInfo.name.trim();
    }
    if (input.customerInfo.email?.trim()) {
      cleanedInfo.email = input.customerInfo.email.trim();
    }
    if (input.customerInfo.phone?.trim()) {
      cleanedInfo.phone = input.customerInfo.phone.trim();
    }
    if (Object.keys(cleanedInfo).length > 0) {
      payload.customer_info = cleanedInfo;
    }
  }

  try {
    const response = await fetch(`${config.baseUrl}/epayment/initiate/`, {
      method: "POST",
      headers: {
        Authorization: `Key ${secretKey}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(payload),
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });

    const raw = (await response.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;

    if (!response.ok || !raw) {
      const detail =
        (raw && typeof raw.detail === "string" && raw.detail) ||
        (raw && typeof raw.error_key === "string" && raw.error_key) ||
        (raw ? JSON.stringify(raw) : `HTTP ${response.status}`);
      return {
        ok: false,
        statusCode: response.status,
        raw,
        error: `Khalti initiate failed: ${detail}`,
      };
    }

    const pidx = typeof raw.pidx === "string" ? raw.pidx.trim() : "";
    const paymentUrl =
      typeof raw.payment_url === "string" ? raw.payment_url.trim() : "";

    if (!pidx || !paymentUrl) {
      return {
        ok: false,
        statusCode: response.status,
        raw,
        error: "Khalti API response missing pidx or payment_url.",
      };
    }

    return {
      ok: true,
      pidx,
      paymentUrl,
      expiresAt: typeof raw.expires_at === "string" ? raw.expires_at : null,
      expiresIn: typeof raw.expires_in === "number" ? raw.expires_in : null,
      raw,
    };
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? `Khalti initiate request failed: ${err.message}`
          : "Khalti initiate request failed.",
    };
  }
}

/**
 * Verifies a Khalti transaction server-to-server via `/epayment/lookup/`.
 */
export async function lookupKhaltiPayment(
  pidx: string,
  options?: { secretKey?: string }
): Promise<KhaltiLookupResult> {
  const config = getKhaltiConfig();
  const secretKey = options?.secretKey?.trim() || config.secretKey;
  const cleanPidx = pidx.trim();

  if (!secretKey) {
    return {
      verified: false,
      status: "UNCONFIGURED",
      pidx: cleanPidx,
      totalAmountPaisa: null,
      transactionId: null,
      feePaisa: null,
      refunded: false,
      raw: null,
      error: "Khalti gateway is not configured (missing KHALTI_SECRET_KEY).",
    };
  }

  if (!cleanPidx) {
    return {
      verified: false,
      status: "INVALID_PIDX",
      pidx: "",
      totalAmountPaisa: null,
      transactionId: null,
      feePaisa: null,
      refunded: false,
      raw: null,
      error: "Missing Khalti pidx.",
    };
  }

  try {
    const response = await fetch(`${config.baseUrl}/epayment/lookup/`, {
      method: "POST",
      headers: {
        Authorization: `Key ${secretKey}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({ pidx: cleanPidx }),
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });

    const raw = (await response.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;

    if (!response.ok || !raw) {
      const detail =
        (raw && typeof raw.detail === "string" && raw.detail) ||
        `HTTP ${response.status}`;
      return {
        verified: false,
        status: "API_ERROR",
        pidx: cleanPidx,
        totalAmountPaisa: null,
        transactionId: null,
        feePaisa: null,
        refunded: false,
        raw,
        error: `Khalti lookup failed: ${detail}`,
      };
    }

    const status = typeof raw.status === "string" ? raw.status.trim() : "Unknown";
    const totalAmountPaisa =
      typeof raw.total_amount === "number" && Number.isFinite(raw.total_amount)
        ? raw.total_amount
        : null;
    const transactionId =
      typeof raw.transaction_id === "string" ? raw.transaction_id.trim() : null;
    const feePaisa =
      typeof raw.fee === "number" && Number.isFinite(raw.fee) ? raw.fee : null;
    const refunded = Boolean(raw.refunded);

    const verified = status === "Completed" && !refunded;

    return {
      verified,
      status,
      pidx: typeof raw.pidx === "string" ? raw.pidx : cleanPidx,
      totalAmountPaisa,
      transactionId,
      feePaisa,
      refunded,
      raw,
      error: verified
        ? undefined
        : refunded
          ? "Khalti transaction was refunded."
          : `Khalti transaction status is ${status} (expected Completed).`,
    };
  } catch (err) {
    return {
      verified: false,
      status: "NETWORK_ERROR",
      pidx: cleanPidx,
      totalAmountPaisa: null,
      transactionId: null,
      feePaisa: null,
      refunded: false,
      raw: null,
      error:
        err instanceof Error
          ? `Khalti lookup failed: ${err.message}`
          : "Khalti lookup failed.",
    };
  }
}
