import QRCode from "qrcode";

export type MerchantQrRail =
  | "ESEWA"
  | "KHALTI"
  | "FONEPAY"
  | "NEPALPAY"
  | "BANK_TRANSFER"
  | "DYNAMIC_QR";

export interface BuildMerchantQrPayloadInput {
  provider: MerchantQrRail;
  merchantName: string;
  accountId?: string | null;
  amount: number;
  reference: string;
  bankName?: string | null;
  accountName?: string | null;
  city?: string | null;
  note?: string | null;
}

export type GeneratePaymentQrDataUrlInput =
  | BuildMerchantQrPayloadInput
  | {
      payload: string;
      width?: number;
    };

function isRawPayloadInput(
  input: GeneratePaymentQrDataUrlInput
): input is { payload: string; width?: number } {
  return "payload" in input && typeof input.payload === "string";
}

function formatEmvTlv(tag: string, value: string): string {
  const byteLength = value.length;
  const lenStr = String(byteLength).padStart(2, "0");
  return `${tag}${lenStr}${value}`;
}

/**
 * ISO/IEC 13239 CRC-16/CCITT-FALSE checksum used by EMVCo / NepalQR.
 */
export function computeEmvCoCrc16(payloadWithoutCrcValue: string): string {
  let crc = 0xffff;
  for (let i = 0; i < payloadWithoutCrcValue.length; i++) {
    crc ^= payloadWithoutCrcValue.charCodeAt(i) << 8;
    for (let bit = 0; bit < 8; bit++) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

function sanitizeAscii(input: string, maxLen: number): string {
  return input
    .replace(/[^\x20-\x7E]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen);
}

function formatNprAmount(amount: number): string {
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error("Dynamic QR payment amount must be greater than zero.");
  }
  return amount.toFixed(2);
}

/**
 * Builds an EMVCo-compliant NepalQR string (ISO 4217 currency 524 = NPR, country NP)
 * or provider URI / bank payment string containing the exact merchant ID, NPR amount, and reference.
 */
export function buildMerchantPaymentQrPayload(
  input: BuildMerchantQrPayloadInput
): string {
  const amountStr = formatNprAmount(input.amount);
  const merchantName = sanitizeAscii(input.merchantName || "Showroom Merchant", 25);
  const accountId = (input.accountId ?? "").trim();
  const reference = sanitizeAscii(input.reference || "TXN", 25);
  const city = sanitizeAscii(input.city || "Kathmandu", 15) || "Kathmandu";

  if (input.provider === "ESEWA") {
    const params = new URLSearchParams({
      id: accountId,
      name: merchantName,
      amount: amountStr,
      currency: "NPR",
      ref: reference,
    });
    if (input.note?.trim()) {
      params.set("note", input.note.trim().slice(0, 60));
    }
    return `esewa://pay?${params.toString()}`;
  }

  if (input.provider === "KHALTI") {
    const params = new URLSearchParams({
      id: accountId,
      name: merchantName,
      amount: amountStr,
      currency: "NPR",
      ref: reference,
    });
    if (input.note?.trim()) {
      params.set("note", input.note.trim().slice(0, 60));
    }
    return `khalti://pay?${params.toString()}`;
  }

  if (input.provider === "BANK_TRANSFER") {
    const parts = [
      `BANK:${sanitizeAscii(input.bankName || "Nepal Bank", 40)}`,
      `ACC:${sanitizeAscii(accountId, 40)}`,
      `NAME:${sanitizeAscii(input.accountName || merchantName, 40)}`,
      `AMT:NPR ${amountStr}`,
      `REF:${reference}`,
    ];
    if (input.note?.trim()) {
      parts.push(`NOTE:${sanitizeAscii(input.note.trim(), 50)}`);
    }
    return parts.join("|");
  }

  // FONEPAY, NEPALPAY, or DYNAMIC_QR -> EMVCo TLV (Tag 53 = 524 NPR, Tag 58 = NP, Tag 63 = CRC16)
  const networkDomain =
    input.provider === "NEPALPAY" ? "np.com.nepalpay" : "com.fonepay.www";

  const merchantAccountSubTags = [
    formatEmvTlv("00", networkDomain),
    formatEmvTlv("01", sanitizeAscii(accountId || merchantName, 32)),
  ];
  if (input.bankName?.trim()) {
    merchantAccountSubTags.push(
      formatEmvTlv("02", sanitizeAscii(input.bankName.trim(), 25))
    );
  }
  const tag26 = formatEmvTlv("26", merchantAccountSubTags.join(""));

  const additionalDataSubTags = [
    formatEmvTlv("01", reference),
    formatEmvTlv("05", reference),
  ];
  if (input.note?.trim()) {
    additionalDataSubTags.push(
      formatEmvTlv("08", sanitizeAscii(input.note.trim(), 25))
    );
  }
  const tag62 = formatEmvTlv("62", additionalDataSubTags.join(""));

  const bodyWithoutCrc = [
    formatEmvTlv("00", "01"), // Payload Format Indicator
    formatEmvTlv("01", "12"), // Point of Initiation: 12 = Dynamic QR
    tag26,
    formatEmvTlv("52", "5999"), // Merchant Category Code
    formatEmvTlv("53", "524"), // ISO 4217 NPR
    formatEmvTlv("54", amountStr), // Exact transaction amount
    formatEmvTlv("58", "NP"), // Country Code
    formatEmvTlv("59", merchantName || "Merchant"),
    formatEmvTlv("60", city),
    tag62,
    "6304",
  ].join("");

  const crc = computeEmvCoCrc16(bodyWithoutCrc);
  return `${bodyWithoutCrc}${crc}`;
}

/**
 * Renders a high-contrast PNG QR code data URL (`data:image/png;base64,...`)
 * safe to call on either the server or browser client.
 */
export async function generatePaymentQrDataUrl(
  params: GeneratePaymentQrDataUrlInput
): Promise<string> {
  const payload = isRawPayloadInput(params)
    ? params.payload
    : buildMerchantPaymentQrPayload(params);

  const width =
    isRawPayloadInput(params) && typeof params.width === "number"
      ? params.width
      : 320;

  return QRCode.toDataURL(payload, {
    type: "image/png",
    errorCorrectionLevel: "M",
    margin: 2,
    width,
    color: {
      dark: "#0f172a",
      light: "#ffffff",
    },
  });
}
