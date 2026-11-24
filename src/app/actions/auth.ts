"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { hashOfflinePin } from "@/lib/nepal";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export interface AuthActionState {
  error?: string;
}

const signInSchema = z.object({
  email: z.string().trim().email("Enter a valid corporate email address."),
  password: z.string().min(1, "Password is required."),
});

const bootstrapSchema = z.object({
  fullName: z.string().trim().min(2, "Full name must be at least 2 characters."),
  email: z.string().trim().email("Enter a valid administrator email."),
  phone: z.string().trim().min(7, "Enter a valid Nepal phone number."),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters long."),
  offlinePin: z
    .string()
    .trim()
    .regex(/^\d{4,6}$/, "Offline POS PIN must be 4 to 6 numeric digits."),
});

export async function checkSystemInitialized(): Promise<boolean> {
  const admin = createSupabaseAdminClient();
  const { count, error } = await admin
    .from("user_roles")
    .select("id", { count: "exact", head: true })
    .eq("role", "SUPER_ADMIN");

  if (error) {
    console.error("Failed to check system initialization:", error.message);
    return true;
  }

  return (count ?? 0) > 0;
}

export async function signInAction(
  _prevState: AuthActionState,
  formData: FormData
): Promise<AuthActionState> {
  const parsed = signInSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  });

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid credentials." };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.signInWithPassword({
    email: parsed.data.email,
    password: parsed.data.password,
  });

  if (error || !data.user) {
    return { error: error?.message ?? "Invalid email or password." };
  }

  const admin = createSupabaseAdminClient();
  const { data: profile } = await admin
    .from("users")
    .select("is_active, deleted_at")
    .eq("id", data.user.id)
    .maybeSingle();

  if (!profile || !profile.is_active || profile.deleted_at) {
    await supabase.auth.signOut();
    return {
      error:
        "This account is not active in the Showroom ERP directory. Contact your administrator.",
    };
  }

  const nextPath = formData.get("next");
  const safeRedirect =
    typeof nextPath === "string" &&
    nextPath.startsWith("/") &&
    !nextPath.startsWith("//")
      ? nextPath
      : "/dashboard";

  redirect(safeRedirect);
}

export async function bootstrapSuperAdminAction(
  _prevState: AuthActionState,
  formData: FormData
): Promise<AuthActionState> {
  const admin = createSupabaseAdminClient();

  const { count } = await admin
    .from("user_roles")
    .select("id", { count: "exact", head: true })
    .eq("role", "SUPER_ADMIN");

  if ((count ?? 0) > 0) {
    return {
      error: "A Super Admin already exists. Please sign in at /login.",
    };
  }

  const parsed = bootstrapSchema.safeParse({
    fullName: formData.get("fullName"),
    email: formData.get("email"),
    phone: formData.get("phone"),
    password: formData.get("password"),
    offlinePin: formData.get("offlinePin"),
  });

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid input." };
  }

  const { data: hqOrg, error: orgError } = await admin
    .from("organizations")
    .select("*")
    .eq("org_type", "SHOWROOM_HQ")
    .is("deleted_at", null)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();

  if (orgError || !hqOrg) {
    return {
      error:
        "Showroom A HQ organization (SRA-HQ-001) was not found. Ensure Phase 1 seed data was executed.",
    };
  }

  const { data: createdAuth, error: createAuthError } =
    await admin.auth.admin.createUser({
      email: parsed.data.email,
      password: parsed.data.password,
      email_confirm: true,
      user_metadata: { full_name: parsed.data.fullName },
      app_metadata: {
        role: "SUPER_ADMIN",
        org_id: hqOrg.id,
        province_id: hqOrg.province_id,
        shop_id: hqOrg.id,
      },
    });

  if (createAuthError || !createdAuth.user) {
    return {
      error:
        createAuthError?.message ??
        "Could not create Super Admin auth account.",
    };
  }

  const userId = createdAuth.user.id;
  const pinHash = await hashOfflinePin(parsed.data.offlinePin);

  const { error: userInsertError } = await admin.from("users").insert({
    id: userId,
    full_name: parsed.data.fullName,
    email: parsed.data.email,
    phone: parsed.data.phone,
    primary_org_id: hqOrg.id,
    offline_pin_hash: pinHash,
    is_active: true,
  });

  if (userInsertError) {
    await admin.auth.admin.deleteUser(userId);
    return { error: `Failed to insert user profile: ${userInsertError.message}` };
  }

  const { error: roleInsertError } = await admin.from("user_roles").insert({
    user_id: userId,
    role: "SUPER_ADMIN",
    org_id: hqOrg.id,
    province_id: hqOrg.province_id,
    shop_id: hqOrg.id,
    is_primary: true,
  });

  if (roleInsertError) {
    await admin.auth.admin.deleteUser(userId);
    return { error: `Failed to assign Super Admin role: ${roleInsertError.message}` };
  }

  const supabase = await createSupabaseServerClient();
  const { error: signInError } = await supabase.auth.signInWithPassword({
    email: parsed.data.email,
    password: parsed.data.password,
  });

  if (signInError) {
    redirect("/login?setup=complete");
  }

  redirect("/dashboard");
}

export async function signOutAction(): Promise<void> {
  const supabase = await createSupabaseServerClient();
  await supabase.auth.signOut();
  redirect("/login");
}
