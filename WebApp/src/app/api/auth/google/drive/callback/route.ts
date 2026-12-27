import { NextRequest, NextResponse } from "next/server";
import {
  encryptSession,
  getAuthSessionFromCache,
  SESSION_TTL_SEC,
  type CachedAuthSession,
} from "@/lib/authCache";
import { getRedis } from "@/lib/redis";

type SessionWithDriveRefresh = CachedAuthSession & {
  providerRefreshToken?: string;
};

export async function GET(req: NextRequest) {
  const origin = process.env.NEXT_PUBLIC_APP_URL || req.nextUrl.origin;
  const code = req.nextUrl.searchParams.get("code");
  const state = req.nextUrl.searchParams.get("state");

  if (!code || !state) {
    return NextResponse.redirect(new URL("/expenses?drive=error", origin));
  }

  const redis = getRedis();
  const stateKey = `oauth:drive_state:${state}`;
  const rawState = await redis.get(stateKey);
  await redis.del(stateKey);

  if (!rawState) {
    return NextResponse.redirect(new URL("/expenses?drive=expired", origin));
  }

  const { sid, returnTo } = JSON.parse(rawState) as {
    sid: string;
    returnTo: string;
  };

  const existing = (await getAuthSessionFromCache(
    sid,
  )) as SessionWithDriveRefresh | null;
  if (!existing) {
    return NextResponse.redirect(new URL("/login", origin));
  }

  const clientId = process.env.GOOGLE_WEB_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    return NextResponse.redirect(
      new URL("/expenses?drive=config_error", origin),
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
      redirect_uri: `${origin}/api/auth/google/drive/callback`,
    }),
  });

  if (!tokenRes.ok) {
    return NextResponse.redirect(
      new URL("/expenses?drive=token_error", origin),
    );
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

  const ttl = await redis.ttl(`auth:sess:${sid}`);
  await redis.set(
    `auth:sess:${sid}`,
    encryptSession(updated),
    "EX",
    ttl > 0 ? ttl : SESSION_TTL_SEC,
  );

  const target = new URL(returnTo || "/expenses", origin);
  target.searchParams.set("drive", "connected");
  return NextResponse.redirect(target);
}
