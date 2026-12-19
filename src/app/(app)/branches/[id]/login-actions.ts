"use server";

import { revalidatePath } from "next/cache";
import { requireSuperAdmin } from "@/lib/auth";
import { makeLogin, resetLogin, switchLogin } from "@/lib/logins";
import { isUuid, makeHandover, type Handover } from "@/lib/staff";
import { createClient } from "@/lib/supabase/server";
import { checkStaff } from "@/lib/validation/staff";

// A shop's logins (T57), on an external shop's page. Super Admin only (agents
// may edit shops but must never hand out logins). Each action checks again:
// Server Actions can be called directly, not only from the page.

export type ShopLoginProblem = "badName" | "badEmail" | "emailTaken" | "notAllowed" | "failed";
export type ShopLoginState =
  | { status: "idle" }
  | { status: "invalid"; problems: ShopLoginProblem[]; values: { fullName: string; email: string } }
  | { status: "created"; handover: Handover; at: number };

/** Adds a login for an external shop that is on: name + email → temporary password and QR. */
export async function createShopLogin(shopId: string, _previous: ShopLoginState, formData: FormData): Promise<ShopLoginState> {
  const me = await requireSuperAdmin();
  const check = checkStaff({ fullName: formData.get("fullName"), email: formData.get("email"), phone: "" });
  const values = { fullName: check.value.fullName, email: check.value.email };
  if (!check.ok) return { status: "invalid", problems: check.problems.filter((p) => p !== "badPhone"), values };
  if (!isUuid(shopId)) return { status: "invalid", problems: ["notAllowed"], values };

  const supabase = await createClient();
  // Shops are never deleted, only switched off.
  const [shop, role] = await Promise.all([
    supabase.from("shops").select("id").eq("id", shopId).eq("kind", "external").eq("is_active", true).maybeSingle(),
    supabase.from("roles").select("id").eq("is_shop", true).is("deleted_at", null).maybeSingle<{ id: string }>(),
  ]);
  if (shop.error || role.error) {
    console.error("createShopLogin:", shop.error?.message ?? role.error?.message);
    return { status: "invalid", problems: ["failed"], values };
  }
  if (!shop.data || !role.data) return { status: "invalid", problems: ["notAllowed"], values };

  const made = await makeLogin(me.id, {
    fullName: values.fullName,
    email: values.email,
    phone: null,
    profile: { role: "shop", role_id: role.data.id, shop_id: shopId },
  });
  if (!made.ok) return { status: "invalid", problems: [made.problem], values };

  revalidatePath(`/branches/${shopId}`);
  return { status: "created", handover: await makeHandover(values.fullName, values.email, made.password), at: Date.now() };
}

export type ShopLoginResult = { ok: true; handover?: Handover } | { ok: false };

/** A shop login these actions may touch: Super Admin asking, and the profile really is a shop's. */
async function shopLoginTarget(id: string) {
  const me = await requireSuperAdmin();
  if (!isUuid(id)) return null;
  const supabase = await createClient();
  const { data } = await supabase
    .from("profiles")
    .select("id, full_name, email, shop_id")
    .eq("id", id)
    .eq("role", "shop")
    .maybeSingle<{ id: string; full_name: string; email: string; shop_id: string }>();
  return data ? { me, target: { id: data.id, fullName: data.full_name, email: data.email }, shopId: data.shop_id } : null;
}

export async function setShopLoginOn(id: string, turnOn: boolean): Promise<ShopLoginResult> {
  const found = await shopLoginTarget(id);
  if (!found || typeof turnOn !== "boolean" || !(await switchLogin(found.me.id, id, turnOn))) return { ok: false };
  revalidatePath(`/branches/${found.shopId}`);
  return { ok: true };
}

export async function resetShopLoginPassword(id: string): Promise<ShopLoginResult> {
  const found = await shopLoginTarget(id);
  if (!found) return { ok: false };
  const handover = await resetLogin(found.me.id, found.target);
  if (!handover) return { ok: false };
  revalidatePath(`/branches/${found.shopId}`);
  return { ok: true, handover };
}
