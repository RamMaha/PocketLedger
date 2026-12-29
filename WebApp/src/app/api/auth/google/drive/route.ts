import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { checkServerSession } from "@/lib/sessionGuard";

export const DRIVE_STATE_COOKIE_NAME = "el_drive_state";

function safeReturnTo(raw: string | null): string {
  if (raw && raw.startsWith("/") && !raw.startsWith("//") && raw !== "/login") {
    return raw;
  }
  return "/expenses";
}

export async function GET(req: NextRequest) {
  const auth = await checkServerSession();
  if (auth.status !== "authenticated") {
    return NextResponse.redirect(new URL("/login", req.nextUrl.origin));
  }

  const clientId = process.env.GOOGLE_WEB_CLIENT_ID;
  const origin = process.env.NEXT_PUBLIC_APP_URL || req.nextUrl.origin;
  if (!clientId) {
    return NextResponse.json(
      { error: "GOOGLE_WEB_CLIENT_ID is required" },
      { status: 500 },
    );
  }

  const state = crypto.randomBytes(24).toString("hex");
  const returnTo = safeReturnTo(req.nextUrl.searchParams.get("returnTo"));

  const redirectUri = `${origin}/api/auth/google/drive/callback`;
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: "openid email profile https://www.googleapis.com/auth/drive.file",
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    state,
  });

  const res = NextResponse.redirect(
    `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`,
  );

  res.cookies.set(
    DRIVE_STATE_COOKIE_NAME,
    JSON.stringify({ state, returnTo, expMs: Date.now() + 600_000 }),
    {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/api/auth/google/drive/callback",
      maxAge: 600,
    },
  );

  return res;
}
