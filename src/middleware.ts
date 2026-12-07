import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import {
  getSupabasePublishableKey,
  getSupabaseUrl,
} from "@/lib/supabase/env";
import type { UserRole } from "@/types/database";

const PUBLIC_PATHS = [
  "/login",
  "/register",
  "/setup",
  "/api/health",
  "/api/payments",
];

const ROLE_ROUTE_RESTRICTIONS: Array<{
  prefix: string;
  deniedRoles: UserRole[];
}> = [
  {
    prefix: "/users",
    deniedRoles: ["DISPATCH_OFFICER", "PROVINCE_MANAGER", "SUB_DEALER"],
  },
  {
    prefix: "/barcodes",
    deniedRoles: ["SUB_DEALER", "PROVINCE_MANAGER"],
  },
  {
    prefix: "/catalog",
    deniedRoles: ["SUB_DEALER"],
  },
  {
    prefix: "/dispatch",
    deniedRoles: ["SUB_DEALER"],
  },
];

export async function middleware(request: NextRequest) {
  let response = NextResponse.next({
    request: {
      headers: request.headers,
    },
  });

  const supabase = createServerClient(
    getSupabaseUrl(),
    getSupabasePublishableKey(),
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(
          cookiesToSet: Array<{
            name: string;
            value: string;
            options: CookieOptions;
          }>
        ) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          );
          response = NextResponse.next({
            request: {
              headers: request.headers,
            },
          });
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  const {
    data: { session },
  } = await supabase.auth.getSession();
  const user = session?.user ?? null;

  const { pathname } = request.nextUrl;
  const isPublicPath = PUBLIC_PATHS.some(
    (path) => pathname === path || pathname.startsWith(`${path}/`)
  );

  if (!user && !isPublicPath) {
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = "/login";
    if (pathname !== "/") {
      loginUrl.searchParams.set("next", pathname);
    }
    return NextResponse.redirect(loginUrl);
  }

  const isInvalidSessionLogin =
    pathname === "/login" &&
    request.nextUrl.searchParams.get("session") === "invalid";

  if (
    user &&
    !isInvalidSessionLogin &&
    (pathname === "/login" || pathname === "/setup" || pathname === "/register")
  ) {
    const dashUrl = request.nextUrl.clone();
    dashUrl.pathname = "/dashboard";
    dashUrl.search = "";
    return NextResponse.redirect(dashUrl);
  }

  if (user) {
    const role = user.app_metadata?.role as UserRole | undefined;
    if (role) {
      for (const rule of ROLE_ROUTE_RESTRICTIONS) {
        if (
          (pathname === rule.prefix || pathname.startsWith(`${rule.prefix}/`)) &&
          rule.deniedRoles.includes(role)
        ) {
          const forbiddenUrl = request.nextUrl.clone();
          forbiddenUrl.pathname = "/dashboard";
          forbiddenUrl.searchParams.set("error", "forbidden");
          return NextResponse.redirect(forbiddenUrl);
        }
      }
    }
  }

  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|sw\\.js|manifest\\.webmanifest|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
