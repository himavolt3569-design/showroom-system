import { NextResponse, type NextRequest } from "next/server";
import { LOGIN_PATH, PROFILE_COLUMNS, type ProfileRow } from "@/lib/auth-rules";
import { createClient } from "@/lib/supabase/server";

/**
 * A switched-off login lands here (src/lib/auth.ts): it is logged out on this
 * device and sees the login page with a note. Someone whose login is on just
 * goes home, so a link to this address can't log people out.
 */
export async function GET(request: NextRequest) {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();

  if (data?.claims) {
    const { data: profile } = await supabase
      .from("profiles")
      .select(PROFILE_COLUMNS)
      .eq("id", data.claims.sub)
      .maybeSingle<ProfileRow>();
    // A shop login also stops when its shop is switched off (T57): my_shop() is null then.
    const shopOn = profile?.role !== "shop" || Boolean((await supabase.rpc("my_shop")).data);
    if (profile?.is_active && shopOn) return NextResponse.redirect(new URL("/", request.url));
    await supabase.auth.signOut({ scope: "local" });
  }

  const response = NextResponse.redirect(new URL(`${LOGIN_PATH}?reason=off`, request.url));
  // The sign-out above can fail for a banned login; drop the session cookies anyway.
  for (const cookie of request.cookies.getAll()) {
    if (cookie.name.startsWith("sb-")) response.cookies.delete(cookie.name);
  }
  return response;
}
