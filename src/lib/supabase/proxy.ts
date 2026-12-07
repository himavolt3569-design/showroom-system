import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { LOGIN_PATH, isAuthStepPath, isPublicPath, safeNext } from "@/lib/auth-rules";
import { supabasePublishableKey, supabaseUrl } from "./env";

/**
 * Runs before every page (src/proxy.ts):
 *   1. refreshes the login session and passes the new cookies to both the page and the browser;
 *   2. sends anyone not logged in to the login page, and a logged-in person away from it.
 * Pages check the login again on the server (src/lib/auth.ts).
 */
export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request });
  let noCacheHeaders: Record<string, string> = {};

  const supabase = createServerClient(supabaseUrl(), supabasePublishableKey(), {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) response.cookies.set(name, value, options);
        // Stops a CDN from caching a response that carries someone's session.
        noCacheHeaders = headers;
        for (const [key, value] of Object.entries(headers)) response.headers.set(key, value);
      },
    },
  });

  // Checks the session and refreshes it if it has expired. Keep this right
  // after createServerClient, with nothing in between.
  const { data } = await supabase.auth.getClaims();
  const loggedIn = Boolean(data?.claims);
  const { pathname, search } = request.nextUrl;

  // Only page visits are redirected. Form posts (Server Actions) pass through
  // and check the login themselves, so they can answer properly.
  if (request.method !== "GET" && request.method !== "HEAD") return response;

  // QR login and the switched-off log-out work for anyone, logged in or not.
  if (isAuthStepPath(pathname)) return response;

  if (!loggedIn && !isPublicPath(pathname)) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json({ error: "Log in first." }, { status: 401 });
    }
    const url = new URL(LOGIN_PATH, request.url);
    if (pathname !== "/") url.searchParams.set("next", pathname + search);
    return redirectWithCookies(url, response, noCacheHeaders);
  }

  if (loggedIn && isPublicPath(pathname)) {
    const url = new URL(safeNext(request.nextUrl.searchParams.get("next")), request.url);
    return redirectWithCookies(url, response, noCacheHeaders);
  }

  return response;
}

/** A redirect that keeps any refreshed session cookies, so the browser doesn't lose them. */
function redirectWithCookies(url: URL, from: NextResponse, headers: Record<string, string>) {
  const redirect = NextResponse.redirect(url);
  for (const cookie of from.cookies.getAll()) redirect.cookies.set(cookie);
  for (const [key, value] of Object.entries(headers)) redirect.headers.set(key, value);
  return redirect;
}
