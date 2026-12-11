import { createServerClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { LOGIN_PATH, isAuthStepPath, isOpenPath, isPublicPath, safeNext } from "@/lib/auth-rules";
import { PRICE_LINK_LANG_HEADER, isPriceToken, priceLinkTokenOf } from "@/lib/price-list-rules";
import { supabasePublishableKey, supabaseUrl } from "./env";
import { PERF_HEADER, perfOn, perfTag, timedFetch } from "./perf";

/**
 * Runs before every page (src/proxy.ts):
 *   1. refreshes the login session and passes the new cookies to both the page and the browser;
 *   2. sends anyone not logged in to the login page, and a logged-in person away from it.
 * Pages check the login again on the server (src/lib/auth.ts).
 */
export async function updateSession(request: NextRequest) {
  // Speed logging (TEMPORARY, src/lib/supabase/perf.ts): tag the request so the
  // page's database calls can be matched to it. Never trust a tag from outside.
  const started = Date.now();
  const tag = perfOn() ? perfTag(request.nextUrl.pathname) : null;
  if (tag) request.headers.set(PERF_HEADER, tag);
  else request.headers.delete(PERF_HEADER);

  let response = NextResponse.next({ request });
  let noCacheHeaders: Record<string, string> = {};

  const supabase = createServerClient(supabaseUrl(), supabasePublishableKey(), {
    global: tag ? { fetch: timedFetch(tag) } : undefined,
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
  if (tag) console.log(`[perf] ${tag.split("|")[0]} ${request.nextUrl.pathname} proxy ${Date.now() - started}ms ${request.method}`);
  const { pathname, search } = request.nextUrl;

  // Only page visits are redirected. Form posts (Server Actions) pass through
  // and check the login themselves, so they can answer properly.
  if (request.method !== "GET" && request.method !== "HEAD") return response;

  // QR login and the switched-off log-out work for anyone, logged in or not.
  if (isAuthStepPath(pathname)) return response;
  // The shared price list link (/p/price-list/...) works for anyone, logged in or not.
  if (isOpenPath(pathname)) {
    // A wrong, switched-off or replaced link answers 404 here: once the page
    // starts streaming, its status can no longer change (Cache Components).
    // Live or not, the answer is never stored by a browser or a CDN, so a
    // link switched off or replaced can't be served from a kept copy.
    const token = priceLinkTokenOf(pathname);
    if (token !== null && !(await isLivePriceLink(supabase, token))) {
      const gone = request.nextUrl.clone();
      gone.pathname = PRICE_LINK_GONE_PATH;
      // Always set here (never the browser's own), for the page's <title>.
      const headers = new Headers(request.headers);
      headers.set(PRICE_LINK_LANG_HEADER, request.nextUrl.searchParams.get("lang") ?? "");
      return withCookies(NextResponse.rewrite(gone, { status: 404, request: { headers } }), response, NO_CACHE);
    }
    for (const [key, value] of Object.entries(NO_CACHE)) response.headers.set(key, value);
    return response;
  }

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
  return withCookies(NextResponse.redirect(url), from, headers);
}

function withCookies(to: NextResponse, from: NextResponse, headers: Record<string, string>) {
  for (const cookie of from.cookies.getAll()) to.cookies.set(cookie);
  for (const [key, value] of Object.entries(headers)) to.headers.set(key, value);
  return to;
}

const PRICE_LINK_GONE_PATH = "/p/price-list/not-available";

/** The no-cache headers @supabase/ssr adds when it refreshes a session; the price list link always gets them. */
const NO_CACHE: Record<string, string> = {
  "Cache-Control": "private, no-cache, no-store, must-revalidate, max-age=0",
  Expires: "0",
  Pragma: "no-cache",
};

/** Whether a price list link is on: the database gives its company line only for a live token. */
async function isLivePriceLink(supabase: SupabaseClient, token: string): Promise<boolean> {
  if (!isPriceToken(token)) return false;
  const { data, error } = await supabase.rpc("public_price_company", { p_token: token });
  // If the database can't answer, let the page try (it shows the same words if it fails too).
  if (error) return true;
  return Array.isArray(data) && data.length > 0;
}
