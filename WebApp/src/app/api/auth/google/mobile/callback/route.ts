import { NextRequest, NextResponse } from "next/server";
import { MOBILE_OAUTH_COOKIE } from "../route";

export async function GET(req: NextRequest) {
  const origin = process.env.NEXT_PUBLIC_APP_URL || req.nextUrl.origin;
  const code = req.nextUrl.searchParams.get("code");
  const state = req.nextUrl.searchParams.get("state");
  const rawCookie = req.cookies.get(MOBILE_OAUTH_COOKIE)?.value;

  const clearCookie = (res: NextResponse) => {
    res.cookies.set(MOBILE_OAUTH_COOKIE, "", {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/api/auth/google/mobile/callback",
      maxAge: 0,
    });
    return res;
  };

  if (!code || !state || !rawCookie) {
    return clearCookie(
      NextResponse.json({ error: "Missing OAuth state" }, { status: 400 }),
    );
  }

  let cookieData: { state: string; returnUrl: string; expMs: number };
  try {
    cookieData = JSON.parse(rawCookie);
  } catch {
    return clearCookie(
      NextResponse.json({ error: "Invalid OAuth state" }, { status: 400 }),
    );
  }

  if (cookieData.state !== state || Date.now() > cookieData.expMs) {
    return clearCookie(
      NextResponse.json({ error: "Expired OAuth state" }, { status: 400 }),
    );
  }

  const clientId = process.env.GOOGLE_WEB_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    return clearCookie(
      NextResponse.json({ error: "OAuth config missing" }, { status: 500 }),
    );
  }

  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      code,
      grant_type: "authorization_code",
      redirect_uri: `${origin}/api/auth/google/mobile/callback`,
    }),
  });

  if (!tokenRes.ok) {
    const target = new URL(cookieData.returnUrl);
    target.searchParams.set("auth_error", "token_exchange_failed");
    return clearCookie(NextResponse.redirect(target.toString()));
  }

  const tokens = (await tokenRes.json()) as { id_token?: string };
  const target = new URL(cookieData.returnUrl);

  if (!tokens.id_token) {
    target.searchParams.set("auth_error", "missing_id_token");
    return clearCookie(NextResponse.redirect(target.toString()));
  }

  // Pass id_token in fragment so it isn't logged in proxy query strings
  target.hash = `id_token=${encodeURIComponent(tokens.id_token)}`;
  return clearCookie(NextResponse.redirect(target.toString()));
}
