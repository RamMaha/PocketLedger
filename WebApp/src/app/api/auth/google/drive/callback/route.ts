import { NextRequest, NextResponse } from "next/server";
import {
  attachSessionCookie,
  getAuthSessionFromCookie,
  type CachedAuthSession,
} from "@/lib/authCache";
import { DRIVE_STATE_COOKIE_NAME } from "../route";
import { handleCorsOptions, withCorsHeaders } from "@/lib/cors";

type SessionWithDriveRefresh = CachedAuthSession;

export async function OPTIONS(req: NextRequest) {
  return handleCorsOptions(req);
}

export async function GET(req: NextRequest) {
  const origin = process.env.NEXT_PUBLIC_APP_URL || req.nextUrl.origin;
  const code = req.nextUrl.searchParams.get("code");
  const state = req.nextUrl.searchParams.get("state");

  const rawCookie = req.cookies.get(DRIVE_STATE_COOKIE_NAME)?.value;

  const clearAndRedirect = (url: URL) => {
    const res = NextResponse.redirect(url);
    res.cookies.set(DRIVE_STATE_COOKIE_NAME, "", {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/api/auth/google/drive/callback",
      maxAge: 0,
    });
    return withCorsHeaders(req, res);
  };

  if (!code || !state || !rawCookie) {
    return clearAndRedirect(new URL("/expenses?drive=error", origin));
  }

  let parsedState: { state: string; returnTo: string; expMs: number };
  try {
    parsedState = JSON.parse(rawCookie) as {
      state: string;
      returnTo: string;
      expMs: number;
    };
  } catch {
    return clearAndRedirect(new URL("/expenses?drive=expired", origin));
  }

  if (
    parsedState.state !== state ||
    typeof parsedState.expMs !== "number" ||
    Date.now() > parsedState.expMs
  ) {
    return clearAndRedirect(new URL("/expenses?drive=expired", origin));
  }

  const existing =
    (await getAuthSessionFromCookie()) as SessionWithDriveRefresh | null;
  if (!existing) {
    return clearAndRedirect(new URL("/login", origin));
  }

  const clientId = process.env.GOOGLE_WEB_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    return clearAndRedirect(new URL("/expenses?drive=config_error", origin));
  }

  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      code,
      grant_type: "authorization_code",
      redirect_uri: `${origin}/api/auth/google/drive/callback`,
    }),
  });

  if (!tokenRes.ok) {
    return clearAndRedirect(new URL("/expenses?drive=token_error", origin));
  }

  const tokens = (await tokenRes.json()) as {
    access_token: string;
    expires_in?: number;
    refresh_token?: string;
  };

  const updated: SessionWithDriveRefresh = {
    ...existing,
    providerAccessToken: tokens.access_token,
    providerExpiresAtMs: Date.now() + (tokens.expires_in ?? 3600) * 1000,
    providerRefreshToken: tokens.refresh_token || existing.providerRefreshToken,
  };

  const target = new URL(parsedState.returnTo || "/expenses", origin);
  target.searchParams.set("drive", "connected");

  const res = clearAndRedirect(target);
  attachSessionCookie(res, updated);
  return withCorsHeaders(req, res);
}
