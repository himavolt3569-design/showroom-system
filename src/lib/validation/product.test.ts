import { describe, expect, it } from "vitest";
import { checkProduct, type ProductForm, type SizeForm } from "./product";

const CAT = "11111111-1111-4111-8111-111111111111";
const BRAND = "22222222-2222-4222-8222-222222222222";

const size = (over: Partial<SizeForm> = {}): SizeForm => ({
  size: "500ml", unit: "bottle", packSize: "1", mrp: "160", price: "150",
  qtyPrices: [{ qty: "2", price: "280" }, { qty: "3", price: "400" }], barcode: "8901396393401", ...over,
});
const form = (over: Partial<ProductForm> = {}): ProductForm => ({
  name: "  Harpic  Toilet Cleaner ", categoryId: CAT, subCategoryId: "", brandId: BRAND, description: "", commissionPct: "20", expiryWarnDays: "",
  sizes: [size(), size({ size: "1L", mrp: "300", price: "280", qtyPrices: [], barcode: "" })], ...over,
});

describe("checkProduct", () => {
  it("sends the expiry warning days: empty is 30, 1–365 allowed (T12)", () => {
    const days = (expiryWarnDays: string) => checkProduct(form({ expiryWarnDays }), { prices: true });
    expect(days("60")).toMatchObject({ ok: true, payload: { expiry_warn_days: 60 } });
    expect(days("")).toMatchObject({ ok: true, payload: { expiry_warn_days: 30 } });
    expect(days("0")).toMatchObject({ ok: false, problems: ["badWarnDays"] });
    expect(days("400")).toMatchObject({ ok: false, problems: ["badWarnDays"] });
    // Not a price: staff who can't change prices may set it.
    expect(checkProduct(form({ expiryWarnDays: "7" }), { prices: false })).toMatchObject({ ok: true, payload: { expiry_warn_days: 7 } });
  });

  it("turns a good form into what the database takes", () => {
    const result = checkProduct(form(), { prices: true });
    expect(result).toEqual({
      ok: true,
      payload: {
        name: "Harpic Toilet Cleaner", category_id: CAT, sub_category_id: null, brand_id: BRAND, description: null, commission_pct: 20, expiry_warn_days: 30,
        variants: [
          { size: "500ml", unit: "bottle", pack_size: 1, mrp_paisa: 16000, price_paisa: 15000,
            qty_prices: [{ qty: 2, price: 28000 }, { qty: 3, price: 40000 }], barcode: "8901396393401", low_stock_at: 10 },
          { size: "1L", unit: "bottle", pack_size: 1, mrp_paisa: 30000, price_paisa: 28000, qty_prices: [], barcode: null, low_stock_at: 10 },
        ],
      },
    });
  });

  it("sends each size's low stock level: empty is 10, 0 allowed, not a price (T13)", () => {
    const low = (lowStock: string, prices = true) => checkProduct(form({ sizes: [size({ lowStock })] }), { prices });
    expect(low("25")).toMatchObject({ ok: true, payload: { variants: [{ low_stock_at: 25 }] } });
    expect(low("")).toMatchObject({ ok: true, payload: { variants: [{ low_stock_at: 10 }] } });
    expect(low("0")).toMatchObject({ ok: true, payload: { variants: [{ low_stock_at: 0 }] } });
    expect(low("-1")).toMatchObject({ ok: false, sizeProblems: [["badLowStock"]] });
    expect(low("2.5")).toMatchObject({ ok: false, sizeProblems: [["badLowStock"]] });
    expect(low("40", false)).toMatchObject({ ok: true, payload: { variants: [{ low_stock_at: 40 }] } });
  });

  it("needs a name, a category and at least one size", () => {
    expect(checkProduct(form({ name: " ", categoryId: "", sizes: [] }), { prices: true })).toMatchObject({
      ok: false, problems: ["badName", "noCategory", "noSizes"],
    });
  });

  it("refuses a selling price above MRP, or without an MRP", () => {
    const result = checkProduct(form({ sizes: [size({ price: "170" }), size({ size: "1L", mrp: "", qtyPrices: [], barcode: "" })] }), { prices: true });
    expect(result).toMatchObject({ ok: false, sizeProblems: [["priceAboveMrp"], ["priceNeedsMrp"]] });
  });

  it("checks set prices: 2 or more, not dearer than singles, not above MRP, no repeats", () => {
    const sets = (qtyPrices: SizeForm["qtyPrices"]) => checkProduct(form({ sizes: [size({ qtyPrices })] }), { prices: true });
    expect(sets([{ qty: "1", price: "100" }])).toMatchObject({ sizeProblems: [["badQtyPrice"]] });
    expect(sets([{ qty: "2", price: "301" }])).toMatchObject({ sizeProblems: [["setDearer"]] });
    expect(sets([{ qty: "2", price: "280" }, { qty: "2", price: "270" }])).toMatchObject({ sizeProblems: [["sameSetQty"]] });
    // Empty rows are skipped.
    expect(sets([{ qty: "", price: "" }]).ok).toBe(true);
  });

  it("refuses the same size or barcode twice", () => {
    const result = checkProduct(form({ sizes: [size(), size({ size: " 500ML " })] }), { prices: true });
    expect(result).toMatchObject({ ok: false, sizeProblems: [[], ["sameSize", "sameBarcode"]] });
  });

  it("gives a dozen 12 and needs a pack size for a carton", () => {
    const ok = checkProduct(form({ sizes: [size({ unit: "dozen", packSize: "5", barcode: "" })] }), { prices: true });
    expect(ok.ok && ok.payload.variants[0].pack_size).toBe(12);
    const bad = checkProduct(form({ sizes: [size({ unit: "carton", packSize: "0" })] }), { prices: true });
    expect(bad).toMatchObject({ sizeProblems: [["badPackSize"]] });
  });

  it("ignores prices for someone who can't change them", () => {
    const result = checkProduct(form({ commissionPct: "500", sizes: [size({ mrp: "x", price: "999" })] }), { prices: false });
    expect(result.ok && result.payload).toMatchObject({
      commission_pct: null,
      variants: [{ mrp_paisa: null, price_paisa: null, qty_prices: [] }],
    });
  });

  it("sends the price for shops only when the form has the box (T34)", () => {
    const shop = (shopPrice: string, over: Partial<SizeForm> = {}) => checkProduct(form({ sizes: [size({ shopPrice, ...over })] }), { prices: true });
    expect(shop("112")).toMatchObject({ ok: true, payload: { variants: [{ shop_price_paisa: 11200 }] } });
    expect(shop("")).toMatchObject({ ok: true, payload: { variants: [{ shop_price_paisa: null }] } });
    // No MRP is fine: the shop price is then the only one shops can be billed at.
    expect(shop("90", { mrp: "", price: "", qtyPrices: [] })).toMatchObject({ ok: true, payload: { variants: [{ shop_price_paisa: 9000 }] } });
    expect(shop("0")).toMatchObject({ ok: false, sizeProblems: [["badShopPrice"]] });
    expect(shop("x")).toMatchObject({ ok: false, sizeProblems: [["badShopPrice"]] });
    expect(shop("161")).toMatchObject({ ok: false, sizeProblems: [["shopPriceAboveMrp"]] });
    expect(shop("160")).toMatchObject({ ok: true });
    // Without "Change prices" it is neither checked nor sent.
    const blocked = checkProduct(form({ sizes: [size({ shopPrice: "999" })] }), { prices: false });
    expect(blocked.ok && blocked.payload.variants[0]).not.toHaveProperty("shop_price_paisa");
  });

  it("refuses a commission over 100%", () => {
    expect(checkProduct(form({ commissionPct: "120" }), { prices: true })).toMatchObject({ problems: ["badCommission"] });
  });
});

describe("checkProduct: first stock of a new size", () => {
  const stock = (over: Partial<SizeForm>, may = true) => checkProduct(form({ sizes: [size(over)] }), { prices: true, stock: may });

  it("takes a quantity alone, or with a batch", () => {
    expect(stock({ stockQty: " 45 " })).toMatchObject({ ok: true, stock: [{ qty: 45 }] });
    expect(stock({ stockQty: "45", stockBatch: " LOT  1 ", stockExpiry: "2027-06-30" })).toMatchObject({
      ok: true, stock: [{ qty: 45, new_batch: { batch_no: "LOT 1", expires_on: "2027-06-30", warranty_months: null } }],
    });
  });

  it("adds none when it is empty or 0, the size is already saved, or the person can't move stock", () => {
    for (const over of [{}, { stockQty: "" }, { stockQty: "0" }, { stockQty: "45", id: CAT }]) expect(stock(over)).toMatchObject({ ok: true, stock: [null] });
    expect(stock({ stockQty: "45" }, false)).not.toHaveProperty("stock");
  });

  it("refuses a bad quantity, a batch without a quantity, and an expiry without a batch number", () => {
    const bad = (problem: string) => ({ ok: false, sizeProblems: [[problem]] });
    for (const stockQty of ["4.5", "-1", "abc", "1000001"]) expect(stock({ stockQty })).toMatchObject(bad("badStockQty"));
    expect(stock({ stockBatch: "LOT 1" })).toMatchObject(bad("badStockQty"));
    expect(stock({ stockQty: "45", stockExpiry: "2027-06-30" })).toMatchObject(bad("badBatchNo"));
    expect(stock({ stockQty: "45", stockBatch: "L", stockExpiry: "2027-02-31" })).toMatchObject(bad("badExpiry"));
  });
});

describe("checkProduct: cost (T11, Super Admin only)", () => {
  const costs = (over: Partial<SizeForm>[]) => form({ sizes: over.map((o, i) => size({ size: `S${i}`, barcode: "", qtyPrices: [], ...o })) });
  const variants = (result: ReturnType<typeof checkProduct>) => (result.ok ? result.payload.variants : []);

  it("sends each size's cost in paisa, and an empty one as null (clears it)", () => {
    const result = checkProduct(costs([{ cost: "50" }, { cost: "" }, { cost: "Rs 1,200.50" }]), { prices: true, costs: true });
    expect(variants(result).map((v) => v.cost_paisa)).toEqual([5000, null, 120050]);
  });

  it("sends no cost at all when the person may not see costs", () => {
    const result = checkProduct(costs([{ cost: "50" }]), { prices: true });
    expect(variants(result)[0]).not.toHaveProperty("cost_paisa");
    expect(variants(checkProduct(costs([{ cost: "50" }]), { prices: true, costs: false }))[0]).not.toHaveProperty("cost_paisa");
  });

  it("ignores a bad cost typed by someone who may not see costs", () => {
    expect(checkProduct(costs([{ cost: "abc" }]), { prices: true }).ok).toBe(true);
  });

  it("refuses a zero, negative or non-number cost", () => {
    const result = checkProduct(costs([{ cost: "0" }, { cost: "-5" }, { cost: "abc" }, { cost: "1.234" }]), { prices: true, costs: true });
    expect(result).toMatchObject({ ok: false, sizeProblems: [["badCost"], ["badCost"], ["badCost"], ["badCost"]] });
  });

  it("allows a cost above the selling price (a loss), and costs without prices", () => {
    expect(checkProduct(costs([{ cost: "200", mrp: "160", price: "150" }]), { prices: true, costs: true }).ok).toBe(true);
    const noPrices = checkProduct(costs([{ cost: "50" }]), { prices: false, costs: true });
    expect(variants(noPrices)[0]).toMatchObject({ cost_paisa: 5000, mrp_paisa: null });
  });

  it("treats a missing cost field as empty", () => {
    expect(variants(checkProduct(costs([{}]), { prices: true, costs: true }))[0].cost_paisa).toBeNull();
  });
});
