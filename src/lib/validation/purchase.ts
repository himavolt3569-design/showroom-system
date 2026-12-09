// Checks for the Supplier, Purchase bill and Payment forms (T15). The database
// has the same rules (supabase/migrations/*_purchases.sql). The forms send text
// as typed; these turn it into what the tables and functions take.

import { dayText, parseDay } from "../expiry";
import { MAX_PAISA, rsToPaisa } from "../product-rules";
import { MAX_BILL_ITEMS, lineTotal } from "../purchase-rules";
import { MAX_MOVE_QTY } from "../stock-rules";
import { checkBatch } from "./batch";

export const NOTE_MAX = 300;
export const BILL_NO_MAX = 40;
export const REFERENCE_MAX = 60;
export const PAY_METHODS = ["cash", "bank", "cheque", "wallet"] as const;
export type PayMethod = (typeof PAY_METHODS)[number];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const WHOLE = /^\d+$/;
// Same as profiles.phone: digits, spaces and dashes, an optional +.
const PHONE = /^\+?[0-9][0-9 -]{5,18}[0-9]$/;
// Nepal's PAN and VAT numbers are 9 digits.
const PAN_VAT = /^[0-9]{9}$/;

const tidy = (text: string | undefined) => (text ?? "").trim().replace(/\s+/g, " ");

// ---------------------------------------------------------------- Supplier

export type SupplierForm = { name: string; phone: string; address: string; panVat: string; contactName: string };
export type SupplierProblem = "badName" | "badPhone" | "badAddress" | "badPanVat" | "badContact";
export type SupplierPayload = {
  name: string; phone: string | null; address: string | null; pan_vat: string | null; contact_name: string | null;
};

/** Only the name is needed (developer, 2026-12-09); the rest can be filled in later. */
export function checkSupplier(form: SupplierForm): { ok: true; payload: SupplierPayload } | { ok: false; problems: SupplierProblem[] } {
  const name = tidy(form.name);
  const phone = (form.phone ?? "").trim();
  const address = tidy(form.address);
  const panVat = (form.panVat ?? "").trim();
  const contact = tidy(form.contactName);

  const problems: SupplierProblem[] = [];
  if (!name || name.length > 100) problems.push("badName");
  if (phone && !PHONE.test(phone)) problems.push("badPhone");
  if (address.length > 200) problems.push("badAddress");
  if (panVat && !PAN_VAT.test(panVat)) problems.push("badPanVat");
  if (contact.length > 100) problems.push("badContact");

  if (problems.length) return { ok: false, problems };
  return {
    ok: true,
    payload: { name, phone: phone || null, address: address || null, pan_vat: panVat || null, contact_name: contact || null },
  };
}

// ---------------------------------------------------------------- Dates

/** A typed AD date that is not after Nepal's today. */
function checkDay(text: string, today: string): { day: string | null; problem: "badDate" | "futureDate" | null } {
  const parsed = parseDay((text ?? "").trim());
  if (!parsed) return { day: null, problem: "badDate" };
  const day = dayText(parsed);
  return day > today ? { day, problem: "futureDate" } : { day, problem: null };
}

// ---------------------------------------------------------------- Purchase bill

export type BillItemForm = {
  variantId: string;
  /** "" (no batch), a batch id, or "new" (add one with the fields below). */
  batch: string;
  newBatchNo: string;
  newExpiresOn: string;
  newWarranty: string;
  qty: string;
  /** Rupees for one unit, as typed. */
  unitCost: string;
};

export type BillForm = {
  supplierId: string;
  billNo: string;
  billDate: string;
  /** Rupees, as typed; empty = none. */
  discount: string;
  withVat: boolean;
  note: string;
  items: BillItemForm[];
};

export type BillProblem = "noSupplier" | "badBillNo" | "badDate" | "futureDate" | "badNote" | "noItems" | "tooManyItems" | "badDiscount";
export type ItemProblem = "noSize" | "badQty" | "badCost" | "needBatch" | "badBatchNo" | "badExpiry" | "badWarranty";

export type BillItemPayload = {
  variant_id: string;
  batch_id: string | null;
  new_batch?: { batch_no: string; expires_on: string | null; warranty_months: number | null };
  qty: number;
  unit_cost_paisa: number;
};

export type BillPayload = {
  supplier_id: string;
  bill_no: string;
  bill_date: string;
  discount_paisa: number;
  with_vat: boolean;
  note: string | null;
  items: BillItemPayload[];
};

/** A row left blank (no size, quantity or cost) is dropped, not an error. */
export const isEmptyRow = (i: BillItemForm) => !i.variantId.trim() && !i.qty.trim() && !i.unitCost.trim();

/**
 * `today`: Nepal's date, "YYYY-MM-DD" (a bill can't be dated after it).
 * `datedSizes`: sizes that have batches with an expiry date, so they must name one (as stock in).
 * Empty item rows are dropped; `itemProblems` lines up with the rows that are left.
 */
export function checkBill(
  form: BillForm,
  { today, datedSizes }: { today: string; datedSizes: ReadonlySet<string> },
): { ok: true; payload: BillPayload } | { ok: false; problems: BillProblem[]; itemProblems: ItemProblem[][] } {
  const problems: BillProblem[] = [];
  const supplierId = (form.supplierId ?? "").trim();
  if (!UUID.test(supplierId)) problems.push("noSupplier");

  const billNo = tidy(form.billNo);
  if (!billNo || billNo.length > BILL_NO_MAX) problems.push("badBillNo");

  const date = checkDay(form.billDate, today);
  if (date.problem) problems.push(date.problem);

  const note = tidy(form.note);
  if (note.length > NOTE_MAX) problems.push("badNote");

  const rows = (form.items ?? []).filter((i) => !isEmptyRow(i));
  if (rows.length === 0) problems.push("noItems");
  if (rows.length > MAX_BILL_ITEMS) problems.push("tooManyItems");

  const items: BillItemPayload[] = [];
  const itemProblems = rows.map((row) => {
    const p: ItemProblem[] = [];
    const variantId = row.variantId.trim();
    if (!UUID.test(variantId)) p.push("noSize");

    const qtyText = row.qty.trim();
    const qty = WHOLE.test(qtyText) ? Number(qtyText) : NaN;
    if (!(qty >= 1 && qty <= MAX_MOVE_QTY)) p.push("badQty");

    const cost = rsToPaisa(row.unitCost);
    if (cost === null || Number.isNaN(cost) || cost < 1) p.push("badCost");

    const batch = row.batch.trim();
    let batchId: string | null = null;
    let newBatch: BillItemPayload["new_batch"];
    if (batch === "new") {
      const check = checkBatch({
        variantId: UUID.test(variantId) ? variantId : "00000000-0000-4000-8000-000000000000",
        batchNo: row.newBatchNo, expiresOn: row.newExpiresOn, warrantyMonths: row.newWarranty,
      });
      if (check.ok) {
        const { batch_no, expires_on, warranty_months } = check.payload;
        newBatch = { batch_no, expires_on, warranty_months };
      } else p.push(...(check.problems.filter((x) => x !== "noSize") as ItemProblem[]));
    } else if (UUID.test(batch)) batchId = batch;
    else if (datedSizes.has(variantId)) p.push("needBatch");

    if (p.length === 0) {
      items.push({ variant_id: variantId, batch_id: batchId, ...(newBatch ? { new_batch: newBatch } : {}), qty, unit_cost_paisa: cost! });
    }
    return p;
  });

  const discountText = (form.discount ?? "").trim();
  const discount = discountText ? rsToPaisa(discountText) : 0;
  const itemsOk = itemProblems.every((p) => p.length === 0);
  const subtotal = items.reduce((sum, i) => sum + lineTotal(i.qty, i.unit_cost_paisa), 0);
  if (discount === null || Number.isNaN(discount) || (itemsOk && rows.length > 0 && discount > subtotal) || subtotal > MAX_PAISA) {
    problems.push("badDiscount");
  }

  if (problems.length || !itemsOk) return { ok: false, problems, itemProblems };
  return {
    ok: true,
    payload: {
      supplier_id: supplierId, bill_no: billNo, bill_date: date.day!, discount_paisa: discount ?? 0,
      with_vat: Boolean(form.withVat), note: note || null, items,
    },
  };
}

// ---------------------------------------------------------------- Payment

export type PaymentForm = { supplierId: string; paidOn: string; amount: string; method: string; reference: string; note: string };
export type PaymentProblem = "noSupplier" | "badDate" | "futureDate" | "badAmount" | "badMethod" | "badReference" | "badNote";
export type PaymentPayload = {
  supplier_id: string; paid_on: string; amount_paisa: number; method: PayMethod; reference: string | null; note: string | null;
};

export function checkPayment(form: PaymentForm, today: string): { ok: true; payload: PaymentPayload } | { ok: false; problems: PaymentProblem[] } {
  const problems: PaymentProblem[] = [];
  const supplierId = (form.supplierId ?? "").trim();
  if (!UUID.test(supplierId)) problems.push("noSupplier");

  const date = checkDay(form.paidOn, today);
  if (date.problem) problems.push(date.problem);

  const amount = rsToPaisa(form.amount ?? "");
  if (amount === null || Number.isNaN(amount) || amount < 1) problems.push("badAmount");

  const method = PAY_METHODS.find((m) => m === form.method);
  if (!method) problems.push("badMethod");

  const reference = tidy(form.reference);
  if (reference.length > REFERENCE_MAX) problems.push("badReference");
  const note = tidy(form.note);
  if (note.length > NOTE_MAX) problems.push("badNote");

  if (problems.length) return { ok: false, problems };
  return {
    ok: true,
    payload: { supplier_id: supplierId, paid_on: date.day!, amount_paisa: amount!, method: method!, reference: reference || null, note: note || null },
  };
}

/** Why a bill or payment is cancelled: needed, up to 300 characters. Null if not right. */
export function checkCancelReason(text: string): string | null {
  const reason = tidy(text);
  return reason && reason.length <= NOTE_MAX ? reason : null;
}
