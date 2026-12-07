import { NextResponse, type NextRequest } from "next/server";
import { LOGIN_PATH, PASSWORD_PATH } from "@/lib/auth-rules";
import { createClient } from "@/lib/supabase/server";

/**
 * The staff login QR code opens this address (T5). It holds a one-time login
 * link that Super Admin made with the new or reset password. Opening it logs
 * the staff member in on that phone and asks them to choose their own password.
 * The link works once, and only until it expires (Supabase: 1 hour).
 */
export async function GET(request: NextRequest) {
  const tokenHash = request.nextUrl.searchParams.get("token_hash");
  const failed = NextResponse.redirect(new URL(`${LOGIN_PATH}?reason=qr`, request.url));
  if (!tokenHash) return failed;

  const supabase = await createClient();
  const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: "email" });
  if (error) {
    console.error("qr login:", error.code ?? error.status, error.message);
    return failed;
  }
  return NextResponse.redirect(new URL(PASSWORD_PATH, request.url));
}
