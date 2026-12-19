import "server-only";
import { headers } from "next/headers";
import QRCode from "qrcode";
import { QR_LOGIN_PATH } from "./auth-rules";
import { createAdminClient } from "./supabase/admin";
import { createClient } from "./supabase/server";

/** A staff member as the Staff page shows them. */
export type StaffMember = {
  id: string;
  fullName: string;
  email: string;
  phone: string | null;
  role: "super_admin" | "staff";
  roleId: string | null;
  roleName: string | null;
  isActive: boolean;
  mustChangePassword: boolean;
  switchedOffAt: string | null;
  photoUrl: string | null;
  locked: boolean;
};

type Row = {
  id: string;
  full_name: string;
  email: string;
  phone: string | null;
  role: string;
  is_active: boolean;
  must_change_password: boolean;
  switched_off_at: string | null;
  photo_path: string | null;
  role_id: string | null;
  role_ref: { name: string } | null;
};

const COLUMNS =
  "id, full_name, email, phone, role, is_active, must_change_password, switched_off_at, photo_path, role_id, role_ref:roles!profiles_role_id_fkey(name)";
export const PHOTO_BUCKET = "staff-photos";

/**
 * Every profile Super Admin may see, Super Admin first, then by name. Reads as
 * the logged-in person, so RLS decides: staff would get only their own row.
 */
export async function listStaff(): Promise<StaffMember[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("profiles")
    .select(COLUMNS)
    .neq("role", "shop") // shops' logins live on their shop's page (T57)
    .order("role", { ascending: false })
    .order("full_name")
    .returns<Row[]>();
  if (error) throw new Error(`Couldn't read staff: ${error.message}`);
  return withLocksAndPhotos(data);
}

export async function getStaff(id: string): Promise<StaffMember | null> {
  if (!isUuid(id)) return null;
  const supabase = await createClient();
  // Never a shop's login (T57): no Staff page or staff action may touch one.
  const { data, error } = await supabase.from("profiles").select(COLUMNS).eq("id", id).neq("role", "shop").maybeSingle<Row>();
  if (error) throw new Error(`Couldn't read the staff member: ${error.message}`);
  return data ? (await withLocksAndPhotos([data]))[0] : null;
}

export function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

/** Adds the lock state (server-only table) and short-lived photo links. */
async function withLocksAndPhotos(rows: Row[]): Promise<StaffMember[]> {
  if (rows.length === 0) return [];
  const admin = createAdminClient();

  const { data: locks, error: lockError } = await admin
    .from("login_lockouts")
    .select("email")
    .in("email", rows.map((r) => r.email))
    .not("locked_at", "is", null);
  if (lockError) throw new Error(`Couldn't read login locks: ${lockError.message}`);
  const locked = new Set((locks ?? []).map((l: { email: string }) => l.email));

  const paths = rows.map((r) => r.photo_path).filter((p): p is string => Boolean(p));
  const photoUrls = new Map<string, string>();
  if (paths.length) {
    const { data: signed } = await admin.storage.from(PHOTO_BUCKET).createSignedUrls(paths, 60 * 60);
    for (const item of signed ?? []) if (item.path && item.signedUrl) photoUrls.set(item.path, item.signedUrl);
  }

  return rows.map((r) => ({
    id: r.id,
    fullName: r.full_name,
    email: r.email,
    phone: r.phone,
    role: r.role === "super_admin" ? "super_admin" : "staff",
    roleId: r.role_id,
    roleName: r.role_ref?.name ?? null,
    isActive: r.is_active,
    mustChangePassword: r.must_change_password,
    switchedOffAt: r.switched_off_at,
    photoUrl: r.photo_path ? (photoUrls.get(r.photo_path) ?? null) : null,
    locked: locked.has(r.email),
  }));
}

/** What Super Admin hands a staff member: the temporary password and a login QR code. */
export type Handover = { name: string; email: string; password: string; qrSvg: string | null };

/**
 * Makes the login QR code: a one-time login link (Supabase magic link, no email
 * is sent) that opens /auth/confirm on this site. If the link can't be made, the
 * temporary password still works, so the QR code is simply left out.
 */
export async function makeHandover(name: string, email: string, password: string): Promise<Handover> {
  let qrSvg: string | null = null;
  try {
    const admin = createAdminClient();
    const { data, error } = await admin.auth.admin.generateLink({ type: "magiclink", email });
    if (error) throw error;
    const url = new URL(QR_LOGIN_PATH, await siteOrigin());
    url.searchParams.set("token_hash", data.properties.hashed_token);
    qrSvg = await QRCode.toString(url.toString(), {
      type: "svg",
      margin: 1,
      errorCorrectionLevel: "M",
      color: { dark: "#1f2937", light: "#ffffff" },
    });
  } catch (problem) {
    console.error("handover: no QR code", problem instanceof Error ? problem.message : problem);
  }
  return { name, email, password, qrSvg };
}

/** This site's address, as the browser that sent the form sees it. */
async function siteOrigin(): Promise<string> {
  const h = await headers();
  const origin = h.get("origin");
  if (origin) return origin;
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

/** Uploads a staff photo (already made small in the browser) and returns its path. */
export async function uploadStaffPhoto(userId: string, photo: File): Promise<string> {
  const ext = photo.type === "image/png" ? "png" : photo.type === "image/jpeg" ? "jpg" : "webp";
  // A new name each time: old photos are kept, never overwritten (nothing is deleted).
  const path = `${userId}/${Date.now()}.${ext}`;
  const { error } = await createAdminClient()
    .storage.from(PHOTO_BUCKET)
    .upload(path, photo, { contentType: photo.type, upsert: false });
  if (error) throw new Error(`Photo upload failed: ${error.message}`);
  return path;
}
