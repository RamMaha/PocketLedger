import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { corsJson, handleCorsOptions, withCorsHeaders } from "@/lib/cors";

export const MOBILE_OAUTH_COOKIE = "pl_mobile_oauth";

function isAllowedReturnUrl(raw: string | null): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (
      parsed.protocol === "exp:" ||
      parsed.protocol === "pocketledger:" ||
      parsed.hostname === "localhost" ||
      parsed.hostname === "127.0.0.1"
    ) {
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
}

export async function OPTIONS(req: NextRequest) {
  return handleCorsOptions(req);
}

export async function GET(req: NextRequest) {
  const clientId = process.env.GOOGLE_WEB_CLIENT_ID;
  const origin = process.env.NEXT_PUBLIC_APP_URL || req.nextUrl.origin;
  const returnUrl = isAllowedReturnUrl(
    req.nextUrl.searchParams.get("returnUrl"),
  );

  if (!clientId) {
    return corsJson(
      req,
      { error: "GOOGLE_WEB_CLIENT_ID is required" },
      { status: 500 },
    );
  }
  if (!returnUrl) {
    return corsJson(
      req,
      { error: "Invalid or missing returnUrl" },
      { status: 400 },
    );
  }

  const state = crypto.randomBytes(24).toString("hex");
  const nonce = crypto.randomBytes(16).toString("hex");
  const redirectUri = `${origin}/api/auth/google/mobile/callback`;

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: "openid email profile",
    access_type: "online",
    prompt: "select_account",
    state,
    nonce,
  });

  const res = NextResponse.redirect(
    `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`,
  );

  res.cookies.set(
    MOBILE_OAUTH_COOKIE,
    JSON.stringify({ state, returnUrl, expMs: Date.now() + 600_000 }),
    {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/api/auth/google/mobile/callback",
      maxAge: 600,
    },
  );

  return withCorsHeaders(req, res);
}
