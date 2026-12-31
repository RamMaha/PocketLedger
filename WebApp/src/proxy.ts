import { NextRequest, NextResponse } from "next/server";

const SESSION_COOKIE_NAME = "el_sid";

export function proxy(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  const hasSessionCookie = Boolean(req.cookies.get(SESSION_COOKIE_NAME)?.value);

  // Allow /login through when unauthenticated or when flagged as stale by the server
  if (pathname === "/login") {
    const isStale = req.nextUrl.searchParams.has("stale");
    if (!hasSessionCookie || isStale) {
      return NextResponse.next();
    }
    const nextParam = req.nextUrl.searchParams.get("next");
    const safeTarget =
      nextParam &&
      nextParam.startsWith("/") &&
      !nextParam.startsWith("//") &&
      nextParam !== "/login"
        ? nextParam
        : "/";
    const url = req.nextUrl.clone();
    url.pathname = safeTarget;
    url.search = "";
    return NextResponse.redirect(url);
  }

  // Protected app routes (/, /expenses, /income, /settings/*)
  if (!hasSessionCookie) {
    const url = req.nextUrl.clone();
    url.pathname = "/login";
    url.searchParams.set("next", `${pathname}${search}`);
    return NextResponse.redirect(url);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/", "/login", "/expenses/:path*", "/income", "/settings/:path*"],
};
