import type {
  ExpenseCategory,
  OrgType,
  PaymentGatewayProvider,
  PaymentMethod,
  PriceTier,
  SettlementMode,
  UserRole,
} from "@/types/database";

/**
 * Formats an amount in standard Nepali Lakh / Crore grouping (e.g., Rs. 12,34,567.00).
 */
export function formatNPR(
  amount: number | string | null | undefined,
  options: { showDecimals?: boolean; prefix?: string } = {}
): string {
  const { showDecimals = true, prefix = "Rs. " } = options;
  const numeric = typeof amount === "string" ? Number(amount) : (amount ?? 0);
  const safeValue = Number.isFinite(numeric) ? numeric : 0;

  const isNegative = safeValue < 0;
  const absValue = Math.abs(safeValue);
  const fixed = showDecimals ? absValue.toFixed(2) : Math.round(absValue).toString();
  const [intPart, decPart] = fixed.split(".");

  let formattedInt = intPart;
  if (intPart.length > 3) {
    const lastThree = intPart.slice(-3);
    const remaining = intPart.slice(0, -3);
    const grouped = remaining.replace(/\B(?=(\d{2})+(?!\d))/g, ",");
    formattedInt = `${grouped},${lastThree}`;
  }

  const body = decPart !== undefined ? `${formattedInt}.${decPart}` : formattedInt;
  return `${isNegative ? "-" : ""}${prefix}${body}`;
}

// Bikram Sambat month lengths for BS 2080..2086 (AD 2023..2030)
const BS_MONTH_DAYS: Record<number, readonly number[]> = {
  2080: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2081: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2082: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2083: [31, 31, 32, 31, 31, 30, 30, 30, 29, 30, 29, 31],
  2084: [31, 32, 31, 32, 30, 31, 30, 29, 30, 29, 30, 30],
  2085: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2086: [31, 32, 31, 32, 31, 30, 30, 29, 30, 29, 30, 31],
};

// Reference anchor: 2080 Baisakh 1 == 2023-04-14 (Nepal Standard Time UTC+05:45)
const ANCHOR_BS_YEAR = 2080;
const ANCHOR_AD_UTC_MS = Date.UTC(2023, 3, 14);
const BS_MONTH_NAMES = [
  "Baisakh",
  "Jestha",
  "Ashadh",
  "Shrawan",
  "Bhadra",
  "Ashwin",
  "Kartik",
  "Mangsir",
  "Poush",
  "Magh",
  "Falgun",
  "Chaitra",
] as const;

export interface BikramSambatParts {
  year: number;
  monthIndex: number; // 0-11
  monthName: string;
  day: number;
  formatted: string;
  fiscalYear: string;
}

/**
 * Converts a Date or ISO timestamp into Bikram Sambat (NST UTC+05:45) + Nepal Fiscal Year.
 */
export function getBikramSambatParts(
  dateInput?: Date | string | null
): BikramSambatParts {
  const baseDate = dateInput ? new Date(dateInput) : new Date();
  const safeDate = Number.isNaN(baseDate.getTime()) ? new Date() : baseDate;

  // Shift to Nepal Standard Time (+05:45 = 345 minutes)
  const nstMs = safeDate.getTime() + 345 * 60 * 1000;
  const nstDate = new Date(nstMs);
  const targetUtcMidnight = Date.UTC(
    nstDate.getUTCFullYear(),
    nstDate.getUTCMonth(),
    nstDate.getUTCDate()
  );

  let diffDays = Math.floor((targetUtcMidnight - ANCHOR_AD_UTC_MS) / 86400000);
  if (diffDays < 0) {
    const approxYear = nstDate.getUTCFullYear() + 57;
    return {
      year: approxYear,
      monthIndex: 0,
      monthName: "Baisakh",
      day: 1,
      formatted: `${approxYear} Baisakh 01`,
      fiscalYear: `FY ${approxYear}/${String((approxYear + 1) % 100).padStart(2, "0")}`,
    };
  }

  let bsYear = ANCHOR_BS_YEAR;
  let bsMonthIdx = 0;
  let bsDay = 1;

  while (bsYear <= 2086) {
    const months = BS_MONTH_DAYS[bsYear];
    let resolved = false;
    for (let m = 0; m < 12; m++) {
      const mDays = months[m];
      if (diffDays < mDays) {
        bsMonthIdx = m;
        bsDay = diffDays + 1;
        resolved = true;
        break;
      }
      diffDays -= mDays;
    }
    if (resolved) break;
    bsYear++;
  }

  if (bsYear > 2086) {
    const fallbackYear = nstDate.getUTCFullYear() + 57;
    return {
      year: fallbackYear,
      monthIndex: 0,
      monthName: "Baisakh",
      day: 1,
      formatted: `${fallbackYear} Baisakh 01`,
      fiscalYear: `FY ${fallbackYear}/${String((fallbackYear + 1) % 100).padStart(2, "0")}`,
    };
  }

  const monthName = BS_MONTH_NAMES[bsMonthIdx];
  const fyStart = bsMonthIdx >= 3 ? bsYear : bsYear - 1;
  const fyEnd = String((fyStart + 1) % 100).padStart(2, "0");

  return {
    year: bsYear,
    monthIndex: bsMonthIdx,
    monthName,
    day: bsDay,
    formatted: `${bsYear} ${monthName} ${String(bsDay).padStart(2, "0")}`,
    fiscalYear: `FY ${fyStart}/${fyEnd}`,
  };
}

export function toBikramSambat(dateInput?: Date | string | null): string {
  return getBikramSambatParts(dateInput).formatted;
}

export function getCurrentNepalFiscalYear(dateInput?: Date | string | null): string {
  return getBikramSambatParts(dateInput).fiscalYear;
}

/**
 * Deterministic SHA-256 hex digest of a 4-6 digit offline POS PIN (works in Browser & Node 24).
 */
export async function hashOfflinePin(pin: string): Promise<string> {
  const normalized = `SRA-PIN-V1:${pin.trim()}`;
  const data = new TextEncoder().encode(normalized);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

// ----------------------------------------------------------------------------
// Domain Display Labels & Styling Metadata
// ----------------------------------------------------------------------------
export const NEPAL_PROVINCES = [
  { id: 1, code: "KOS", name_en: "Koshi Province", capital: "Biratnagar" },
  { id: 2, code: "MAD", name_en: "Madhesh Province", capital: "Janakpur" },
  { id: 3, code: "BAG", name_en: "Bagmati Province", capital: "Hetauda" },
  { id: 4, code: "GAN", name_en: "Gandaki Province", capital: "Pokhara" },
  { id: 5, code: "LUM", name_en: "Lumbini Province", capital: "Deukhuri" },
  { id: 6, code: "KAR", name_en: "Karnali Province", capital: "Birendranagar" },
  { id: 7, code: "SUD", name_en: "Sudurpashchim Province", capital: "Godawari" },
] as const;

export const ROLE_LABELS: Record<UserRole, string> = {
  SUPER_ADMIN: "Super Admin",
  SHOWROOM_ADMIN: "Store Admin",
  DISPATCH_OFFICER: "Dispatch Officer",
  PROVINCE_MANAGER: "Province Manager",
  SHOPKEEPER: "Shopkeeper",
  SUB_DEALER: "Sub-Dealer",
};

export const ROLE_BADGE_CLASSES: Record<UserRole, string> = {
  SUPER_ADMIN: "bg-slate-900 text-white border-slate-900",
  SHOWROOM_ADMIN: "bg-indigo-50 text-indigo-700 border-indigo-200",
  DISPATCH_OFFICER: "bg-sky-50 text-sky-700 border-sky-200",
  PROVINCE_MANAGER: "bg-amber-50 text-amber-800 border-amber-200",
  SHOPKEEPER: "bg-emerald-50 text-emerald-700 border-emerald-200",
  SUB_DEALER: "bg-teal-50 text-teal-700 border-teal-200",
};

export const ORG_TYPE_LABELS: Record<OrgType, string> = {
  SHOWROOM_HQ: "Central Store HQ",
  REGIONAL_WAREHOUSE: "Regional Hub",
  SHOPKEEPER: "Retail Shop",
  SUB_DEALER: "Sub-Dealer",
};

export const SETTLEMENT_MODE_LABELS: Record<SettlementMode, string> = {
  CONSIGNMENT: "Consignment (Pay on Sale)",
  CREDIT_WHOLESALE: "Credit Wholesale (Invoice)",
  HYBRID: "Hybrid Settlement",
};

export const PRICE_TIER_LABELS: Record<PriceTier, string> = {
  RETAIL: "Retail",
  WHOLESALE: "Wholesale",
  SUB_DEALER: "Sub-Dealer",
};

export const EXPENSE_CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  RENT: "Shop & Warehouse Rent",
  SALARY: "Staff Salary & Wages",
  UTILITIES: "Electricity, Water & Internet",
  TRANSPORT_FREIGHT: "Transport & Freight",
  PACKAGING_SUPPLIES: "Packaging & Store Supplies",
  MARKETING: "Marketing & Promotions",
  MAINTENANCE: "Repairs & Maintenance",
  OTHER: "Other Operating Expense",
};

export const EXPENSE_CATEGORY_BADGE_CLASSES: Record<ExpenseCategory, string> = {
  RENT: "bg-indigo-50 text-indigo-700 border-indigo-200",
  SALARY: "bg-emerald-50 text-emerald-700 border-emerald-200",
  UTILITIES: "bg-sky-50 text-sky-700 border-sky-200",
  TRANSPORT_FREIGHT: "bg-amber-50 text-amber-800 border-amber-200",
  PACKAGING_SUPPLIES: "bg-teal-50 text-teal-700 border-teal-200",
  MARKETING: "bg-purple-50 text-purple-700 border-purple-200",
  MAINTENANCE: "bg-orange-50 text-orange-700 border-orange-200",
  OTHER: "bg-slate-100 text-slate-700 border-slate-200",
};

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  CASH: "Cash",
  BANK_TRANSFER: "Bank Transfer",
  CHEQUE: "Cheque",
  CONNECT_IPS: "connectIPS",
  FONEPAY: "Fonepay QR",
  ESEWA_KHALTI: "eSewa / Khalti",
};

export const GATEWAY_PROVIDER_LABELS: Record<PaymentGatewayProvider, string> = {
  ESEWA: "eSewa ePay",
  KHALTI: "Khalti ePayment",
  DYNAMIC_QR: "Dynamic Merchant QR",
};
