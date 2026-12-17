import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Soft-deletes what earlier test runs left behind: every row named "E2E …",
 * and anything inside an "E2E …" category (a size picked as a sub-category,
 * such as "1L", has no "E2E" in its name). Products go first, because a
 * category, sub-category or brand with live products can't be deleted (T9).
 * One update per table would fail whole if a single row were still in use,
 * so categories go one at a time.
 */
export async function clearTestRows(db: SupabaseClient) {
  const now = new Date().toISOString();
  const gone = { deleted_at: now };
  const { data: categories } = await db.from("categories").select("id").ilike("name", "E2E %").is("deleted_at", null);
  const ids = (categories ?? []).map((c: { id: string }) => c.id);

  await withdrawTestWriteOffs(db, ids);
  await closeTestCounts(db, ids);
  await emptyTestStock(db, ids);
  await clearTestShops(db);
  await clearTestAgents(db);
  await db.from("products").update(gone).ilike("name", "E2E %").is("deleted_at", null);
  if (ids.length) await db.from("products").update(gone).in("category_id", ids).is("deleted_at", null);
  await db.from("sub_categories").update(gone).ilike("name", "E2E %").is("deleted_at", null);
  if (ids.length) await db.from("sub_categories").update(gone).in("category_id", ids).is("deleted_at", null);
  for (const id of ids) {
    const { error } = await db.from("categories").update(gone).eq("id", id);
    if (error) console.warn(`Couldn't clear a test category: ${error.message}`);
  }
  await db.from("brands").update(gone).ilike("name", "E2E %").is("deleted_at", null);
  await clearTestSuppliers(db);
}

/**
 * Test branches (T28) are switched off, never deleted, and a showroom's place
 * goes with it: the other tests expect one place. Runs after the test stock is
 * taken out, because a place with stock must stay.
 */
async function clearTestShops(db: SupabaseClient) {
  // Shop bills and payments (T35) left live: cancelled, the one change they
  // allow. The bills' goods were already taken out of the test stock above.
  const { data: test } = await db.from("shops").select("id").ilike("name", "E2E %").eq("is_active", true);
  const ids = ((test ?? []) as { id: string }[]).map((s) => s.id);
  if (ids.length) {
    const cancel = { cancelled_at: new Date().toISOString(), cancel_reason: "E2E cleanup" };
    for (const table of ["shop_payments", "sales"]) {
      const { error } = await db.from(table).update(cancel).in("shop_id", ids).is("cancelled_at", null);
      if (error) console.warn(`Couldn't cancel test ${table}: ${error.message}`);
    }
  }
  // Agents (T46): no test shop keeps one, switched on or off.
  await db.from("shops").update({ agent_id: null }).ilike("name", "E2E %").not("agent_id", "is", null);
  const { data: shops } = await db.from("shops").update({ is_active: false }).ilike("name", "E2E %").eq("is_active", true).select("location_id");
  const places = ((shops ?? []) as { location_id: string | null }[]).flatMap((s) => s.location_id ?? []);
  if (!places.length) return;
  const { error } = await db.from("locations").update({ deleted_at: new Date().toISOString() }).in("id", places);
  if (error) console.warn(`Couldn't switch off test showrooms: ${error.message}`);
}

/**
 * Test agents (T46): an "E2E …" person's bag is emptied with an "out" line
 * per pile ("E2E cleanup"), their shops are given back to the office, and the
 * bag is switched off (never deleted), as set_agent() would. The other tests
 * expect one place.
 */
async function clearTestAgents(db: SupabaseClient) {
  const { data: people } = await db.from("profiles").select("id").ilike("full_name", "E2E %");
  const ids = ((people ?? []) as { id: string }[]).map((p) => p.id);
  if (!ids.length) return;
  const { data: bags } = await db.from("locations").select("id").in("agent_id", ids).is("deleted_at", null);
  const bagIds = ((bags ?? []) as { id: string }[]).map((b) => b.id);
  if (!bagIds.length) return;
  const { data: piles } = await db.from("stock_on_hand").select("location_id, variant_id, batch_id, qty").in("location_id", bagIds).gt("qty", 0);
  for (const p of (piles ?? []) as { location_id: string; variant_id: string; batch_id: string | null; qty: number }[]) {
    const { error } = await db.from("stock_movements").insert({
      location_id: p.location_id, variant_id: p.variant_id, batch_id: p.batch_id, qty: -p.qty, kind: "out", reason: "other", note: "E2E cleanup",
    });
    if (error) console.warn(`Couldn't empty a test bag: ${error.message}`);
  }
  await db.from("shops").update({ agent_id: null }).in("agent_id", ids);
  const { error } = await db.from("locations").update({ deleted_at: new Date().toISOString() }).in("id", bagIds);
  if (error) console.warn(`Couldn't switch off test bags: ${error.message}`);
}

/**
 * Test suppliers (T15). A supplier with money to settle can't be deleted, and
 * bills and payments are never changed, so a balance left by a failed run is
 * settled first ("E2E cleanup"): live test bills are cancelled, money paid
 * ahead by cancelling the test payments, anything still owed with a payment.
 * Bills stay, cancelled or not, like every ledger line.
 */
async function clearTestSuppliers(db: SupabaseClient) {
  const { data: suppliers } = await db.from("suppliers").select("id").ilike("name", "E2E %").is("deleted_at", null);
  for (const { id } of (suppliers ?? []) as { id: string }[]) {
    // Bills left live by a failed run: cancel them (the one change a bill
    // allows). Their stock was already taken out above, line by line.
    await db.from("purchase_bills").update({ cancelled_at: new Date().toISOString(), cancel_reason: "E2E cleanup" })
      .eq("supplier_id", id).is("cancelled_at", null);
    // Paid ahead: cancel the test payments (the one change a payment allows).
    const before = await db.from("supplier_balances").select("balance_paisa").eq("supplier_id", id).single<{ balance_paisa: number }>();
    if (Number(before.data?.balance_paisa ?? 0) < 0) {
      await db.from("supplier_payments").update({ cancelled_at: new Date().toISOString(), cancel_reason: "E2E cleanup" })
        .eq("supplier_id", id).is("cancelled_at", null);
    }
    const { data: balance } = await db.from("supplier_balances").select("balance_paisa").eq("supplier_id", id).single<{ balance_paisa: number }>();
    const owed = Number(balance?.balance_paisa ?? 0);
    if (owed > 0) {
      await db.from("supplier_payments").insert({
        supplier_id: id, paid_on: new Date().toISOString().slice(0, 10), amount_paisa: owed, method: "cash", note: "E2E cleanup",
      });
    }
    const { error } = await db.from("suppliers").update({ deleted_at: new Date().toISOString() }).eq("id", id);
    if (error) console.warn(`Couldn't clear a test supplier: ${error.message}`);
  }
}

/**
 * Write-offs (T14) on test products that a failed run left waiting would sit
 * in Prem Sir's bell for ever: they are withdrawn (the one change a waiting
 * write-off allows). Decided ones stay, like every record.
 */
async function withdrawTestWriteOffs(db: SupabaseClient, categoryIds: string[]) {
  const live = [
    await db.from("products").select("id").ilike("name", "E2E %").is("deleted_at", null),
    ...(categoryIds.length ? [await db.from("products").select("id").in("category_id", categoryIds).is("deleted_at", null)] : []),
  ];
  const productIds = [...new Set(live.flatMap((r) => (r.data ?? []).map((p: { id: string }) => p.id)))];
  if (!productIds.length) return;
  const { data: sizes } = await db.from("product_variants").select("id").in("product_id", productIds);
  const sizeIds = (sizes ?? []).map((v: { id: string }) => v.id);
  if (!sizeIds.length) return;
  const { error } = await db.from("write_offs").update({ status: "withdrawn", decided_at: new Date().toISOString(), decision_note: "E2E cleanup" })
    .in("variant_id", sizeIds).eq("status", "pending");
  if (error) console.warn(`Couldn't withdraw test write-offs: ${error.message}`);
}

/**
 * Stock counts (T18) can't be deleted. Test counts are in an "E2E …"
 * category; a failed run's open ones are cancelled and waiting ones refused
 * (so none sits in Prem Sir's bell or holds a pile). Closed ones stay.
 */
async function closeTestCounts(db: SupabaseClient, categoryIds: string[]) {
  if (!categoryIds.length) return;
  const now = new Date().toISOString();
  const cancel = await db.from("stock_counts").update({ status: "cancelled", decided_at: now, decision_note: "E2E cleanup" })
    .in("category_id", categoryIds).eq("status", "open");
  const refuse = await db.from("stock_counts").update({ status: "refused", decided_at: now, decision_note: "E2E cleanup" })
    .in("category_id", categoryIds).eq("status", "waiting");
  for (const { error } of [cancel, refuse]) if (error) console.warn(`Couldn't close test counts: ${error.message}`);
}

/**
 * A product that still has stock can't be deleted (T13), and stock lines are
 * never changed. So test stock is taken out with new lines first ("Other",
 * note "E2E cleanup"), the way a person would fix it.
 */
async function emptyTestStock(db: SupabaseClient, categoryIds: string[]) {
  const live = [
    await db.from("products").select("id").ilike("name", "E2E %").is("deleted_at", null),
    ...(categoryIds.length ? [await db.from("products").select("id").in("category_id", categoryIds).is("deleted_at", null)] : []),
  ];
  const productIds = [...new Set(live.flatMap((r) => (r.data ?? []).map((p: { id: string }) => p.id)))];
  if (!productIds.length) return;
  const { data: sizes } = await db.from("product_variants").select("id").in("product_id", productIds);
  const sizeIds = (sizes ?? []).map((v: { id: string }) => v.id);
  if (!sizeIds.length) return;
  const { data: piles } = await db.from("stock_on_hand").select("location_id, variant_id, batch_id, qty").in("variant_id", sizeIds);
  for (const p of (piles ?? []) as { location_id: string; variant_id: string; batch_id: string | null; qty: number }[]) {
    if (p.qty <= 0) continue;
    const { error } = await db.from("stock_movements").insert({
      location_id: p.location_id, variant_id: p.variant_id, batch_id: p.batch_id, qty: -p.qty, kind: "out", reason: "other", note: "E2E cleanup",
    });
    if (error) console.warn(`Couldn't empty test stock: ${error.message}`);
  }
}
