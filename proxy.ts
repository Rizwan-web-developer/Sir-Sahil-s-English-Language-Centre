import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

import { ROLE_HOME } from "@/lib/constants";
import type { UserRole } from "@/types/domain";

const PUBLIC_PATHS = ["/login", "/auth", "/verify"];

/**
 * API routes authenticate themselves (Bearer secret or a session check) and
 * must return JSON 401 rather than an HTML redirect — a fetch() that follows a
 * redirect to /login otherwise receives HTML with status 200 and reports a
 * confusing parse/network error instead of "sign in again".
 */
const SELF_AUTH_PATHS = ["/api"];

const AREA_RULES: Array<{ prefix: string; roles: UserRole[] }> = [
  { prefix: "/admin", roles: ["owner", "reception"] },
  { prefix: "/owner", roles: ["owner"] },
  { prefix: "/portal", roles: ["student"] },
];

function isPublicPath(pathname: string) {
  return PUBLIC_PATHS.some((path) => pathname === path || pathname.startsWith(`${path}/`));
}

function isSelfAuthPath(pathname: string) {
  return SELF_AUTH_PATHS.some((path) => pathname === path || pathname.startsWith(`${path}/`));
}

function areaFor(pathname: string) {
  return AREA_RULES.find((rule) => pathname === rule.prefix || pathname.startsWith(`${rule.prefix}/`));
}

function redirectWithCookies(request: NextRequest, path: string, source?: NextResponse) {
  const url = request.nextUrl.clone();
  const target = new URL(path, request.nextUrl.origin);
  url.pathname = target.pathname;
  url.search = target.search;
  const response = NextResponse.redirect(url);
  source?.cookies.getAll().forEach((cookie) => {
    response.cookies.set(cookie.name, cookie.value);
  });
  return response;
}

export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });
  const { pathname } = request.nextUrl;

  try {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

    if (!url || !anonKey) {
      return isPublicPath(pathname) || isSelfAuthPath(pathname)
        ? response
        : redirectWithCookies(request, "/login");
    }

    const supabase = createServerClient(url, anonKey, {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => {
            request.cookies.set(name, value);
          });
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) => {
            response.cookies.set(name, value, options);
          });
        },
      },
    });

    const {
      data: { user },
    } = await supabase.auth.getUser();

    const isPublic = isPublicPath(pathname);
    const isSelfAuth = isSelfAuthPath(pathname);
    const area = areaFor(pathname);

    if (!user) {
      if (isPublic || isSelfAuth) return response;
      return redirectWithCookies(
        request,
        pathname === "/" ? "/login" : `/login?next=${encodeURIComponent(pathname)}`,
        response,
      );
    }

    // The database profile is the source of truth for the role. `app_metadata`
    // can drift (e.g. an account renamed from owner to reception), which made
    // the proxy allow a page that the server-side guards then rejected.
    let role: UserRole | undefined;
    const { data: profile } = await supabase
      .from("profiles")
      .select("role")
      .eq("id", user.id)
      .maybeSingle();

    if (profile?.role && ["owner", "reception", "student"].includes(profile.role)) {
      role = profile.role as UserRole;
    }

    if (!role) {
      const metaRole = user.app_metadata?.role as UserRole | undefined;
      if (metaRole && ["owner", "reception", "student"].includes(metaRole)) {
        role = metaRole;
      }
    }

    if (!role) {
      return isPublic || isSelfAuth ? response : redirectWithCookies(request, "/login", response);
    }

    const home = ROLE_HOME[role];
    if (pathname === "/login" || pathname === "/") {
      return redirectWithCookies(request, home, response);
    }
    if (area && !area.roles.includes(role)) {
      return redirectWithCookies(request, home, response);
    }

    return response;
  } catch {
    return isPublicPath(pathname) || isSelfAuthPath(pathname)
      ? response
      : redirectWithCookies(request, "/login", response);
  }
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|api/icon|manifest.webmanifest|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|woff2?)$).*)",
  ],
};
