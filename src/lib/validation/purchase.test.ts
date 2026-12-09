import { describe, expect, it } from "vitest";
import {
  checkBill, checkCancelReason, checkPayment, checkSupplier,
  type BillForm, type BillItemForm, type PaymentForm, type SupplierForm,
} from "./purchase";

const SUPPLIER = "6f1c2b9e-3d4a-4b5c-8d9e-0a1b2c3d4e5f";
const SIZE = "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d";
const DATED = "2b3c4d5e-6f7a-4b8c-9d0e-1f2a3b4c5d6e";
const BATCH = "3c4d5e6f-7a8b-4c9d-8e0f-2a3b4c5d6e7f";
const TODAY = "2026-12-09";

describe("checkSupplier", () => {
  const supplier = (over: Partial<SupplierForm> = {}): SupplierForm => ({
    name: "", phone: "", address: "", panVat: "", contactName: "", ...over,
  });

  it("only the name is needed", () => {
    expect(checkSupplier(supplier({ name: "  Reckitt   Nepal " }))).toEqual({
      ok: true,
      payload: { name: "Reckitt Nepal", phone: null, address: null, pan_vat: null, contact_name: null },
    });
  });

  it("tidies every field", () => {
    expect(
      checkSupplier(supplier({
        name: "Reckitt", phone: " 9801234567 ", address: " Balaju,  Kathmandu ", panVat: " 301234567 ", contactName: " Ram  Thapa ",
      })),
    ).toEqual({
      ok: true,
      payload: { name: "Reckitt", phone: "9801234567", address: "Balaju, Kathmandu", pan_vat: "301234567", contact_name: "Ram Thapa" },
    });
  });

  it("refuses a missing or too long name", () => {
    expect(checkSupplier(supplier())).toEqual({ ok: false, problems: ["badName"] });
    expect(checkSupplier(supplier({ name: "x".repeat(101) }))).toEqual({ ok: false, problems: ["badName"] });
  });

  it("checks phone, PAN/VAT (9 digits), address and contact", () => {
    expect(
      checkSupplier(supplier({ name: "A", phone: "abc", panVat: "12345", address: "x".repeat(201), contactName: "x".repeat(101) })),
    ).toEqual({ ok: false, problems: ["badPhone", "badAddress", "badPanVat", "badContact"] });
  });
});

describe("checkBill", () => {
  const item = (over: Partial<BillItemForm> = {}): BillItemForm => ({
    variantId: SIZE, batch: "", newBatchNo: "", newExpiresOn: "", newWarranty: "", qty: "24", unitCost: "50", ...over,
  });
  const bill = (over: Partial<BillForm> = {}): BillForm => ({
    supplierId: SUPPLIER, billNo: " INV-101 ", billDate: "2026-12-08", discount: "", withVat: false, note: "", items: [item()], ...over,
  });
  const dated = new Set([DATED]);
  const ctx = { today: TODAY, datedSizes: dated };

  it("turns a good form into what save_purchase_bill() takes", () => {
    expect(checkBill(bill(), ctx)).toEqual({
      ok: true,
      payload: {
        supplier_id: SUPPLIER, bill_no: "INV-101", bill_date: "2026-12-08", discount_paisa: 0, with_vat: false, note: null,
        items: [{ variant_id: SIZE, batch_id: null, qty: 24, unit_cost_paisa: 5000 }],
      },
    });
  });

  it("takes a discount in rupees, VAT and a note", () => {
    const result = checkBill(bill({ discount: "1,00.50", withVat: true, note: " paid half " }), ctx);
    expect(result.ok && [result.payload.discount_paisa, result.payload.with_vat, result.payload.note]).toEqual([10050, true, "paid half"]);
  });

  it("drops empty item rows", () => {
    const result = checkBill(bill({ items: [item(), item({ variantId: "", qty: "", unitCost: "" })] }), ctx);
    expect(result.ok && result.payload.items.length).toBe(1);
  });

  it("takes an existing batch or a new one", () => {
    const result = checkBill(
      bill({ items: [item({ variantId: DATED, batch: BATCH }), item({ variantId: DATED, batch: "new", newBatchNo: " L 9 ", newExpiresOn: "2027-06-30" })] }),
      ctx,
    );
    expect(result.ok && result.payload.items).toEqual([
      { variant_id: DATED, batch_id: BATCH, qty: 24, unit_cost_paisa: 5000 },
      { variant_id: DATED, batch_id: null, qty: 24, unit_cost_paisa: 5000, new_batch: { batch_no: "L 9", expires_on: "2027-06-30", warranty_months: null } },
    ]);
  });

  it("a size with dated batches needs a batch", () => {
    expect(checkBill(bill({ items: [item({ variantId: DATED })] }), ctx)).toEqual({
      ok: false, problems: [], itemProblems: [["needBatch"]],
    });
  });

  it("checks each item row", () => {
    expect(
      checkBill(bill({ items: [item({ qty: "0" }), item({ unitCost: "abc" }), item({ variantId: "x", qty: "2.5", unitCost: "0" }), item({ batch: "new" })] }), ctx),
    ).toEqual({
      ok: false, problems: [], itemProblems: [["badQty"], ["badCost"], ["noSize", "badQty", "badCost"], ["badBatchNo"]],
    });
  });

  it("checks the bill fields", () => {
    expect(checkBill(bill({ supplierId: "", billNo: "  ", billDate: "2026-13-01", note: "x".repeat(301), items: [] }), ctx)).toEqual({
      ok: false, problems: ["noSupplier", "badBillNo", "badDate", "badNote", "noItems"], itemProblems: [],
    });
  });

  it("a bill can't be dated in the future (Nepal's today)", () => {
    expect(checkBill(bill({ billDate: "2026-12-10" }), ctx)).toEqual({ ok: false, problems: ["futureDate"], itemProblems: [[]] });
    expect(checkBill(bill({ billDate: TODAY }), ctx).ok).toBe(true);
  });

  it("the discount can't be more than the items", () => {
    expect(checkBill(bill({ discount: "1200.01" }), ctx)).toEqual({ ok: false, problems: ["badDiscount"], itemProblems: [[]] });
    expect(checkBill(bill({ discount: "1200" }), ctx).ok).toBe(true);
    expect(checkBill(bill({ discount: "-5" }), ctx)).toEqual({ ok: false, problems: ["badDiscount"], itemProblems: [[]] });
  });

  it("at most 100 items", () => {
    expect(checkBill(bill({ items: Array.from({ length: 101 }, () => item()) }), ctx)).toMatchObject({ ok: false, problems: ["tooManyItems"] });
  });
});

describe("checkPayment", () => {
  const payment = (over: Partial<PaymentForm> = {}): PaymentForm => ({
    supplierId: SUPPLIER, paidOn: "2026-12-09", amount: "5,000", method: "cash", reference: "", note: "", ...over,
  });

  it("turns a good form into what save_supplier_payment() takes", () => {
    expect(checkPayment(payment(), TODAY)).toEqual({
      ok: true,
      payload: { supplier_id: SUPPLIER, paid_on: "2026-12-09", amount_paisa: 500000, method: "cash", reference: null, note: null },
    });
  });

  it("keeps a cheque number and a note", () => {
    const result = checkPayment(payment({ method: "cheque", reference: " CHQ 0012 ", note: " first part " }), TODAY);
    expect(result.ok && [result.payload.reference, result.payload.note]).toEqual(["CHQ 0012", "first part"]);
  });

  it("checks every field", () => {
    expect(
      checkPayment(payment({ supplierId: "x", paidOn: "2026-12-10", amount: "0", method: "gold", reference: "x".repeat(61), note: "x".repeat(301) }), TODAY),
    ).toEqual({ ok: false, problems: ["noSupplier", "futureDate", "badAmount", "badMethod", "badReference", "badNote"] });
    expect(checkPayment(payment({ paidOn: "", amount: "" }), TODAY)).toEqual({ ok: false, problems: ["badDate", "badAmount"] });
  });
});

describe("checkCancelReason", () => {
  it("needs a reason of up to 300 characters", () => {
    expect(checkCancelReason("  wrong   supplier ")).toBe("wrong supplier");
    expect(checkCancelReason("  ")).toBeNull();
    expect(checkCancelReason("x".repeat(301))).toBeNull();
  });
});
