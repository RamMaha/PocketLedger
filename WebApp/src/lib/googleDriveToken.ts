import {
  encryptSession,
  getAuthSessionFromCache,
  SESSION_TTL_SEC,
  type CachedAuthSession,
} from "@/lib/authCache";
import { getRedis } from "@/lib/redis";

export type SessionWithDriveRefresh = CachedAuthSession & {
  providerRefreshToken?: string;
};

export type DriveTokenResult =
  | { ok: true; accessToken: string; session: SessionWithDriveRefresh }
  | { ok: false; reason: "missing_token" | "reconsent_required" };

export async function getValidDriveAccessToken(
  sid: string,
): Promise<DriveTokenResult> {
  const session = (await getAuthSessionFromCache(
    sid,
  )) as SessionWithDriveRefresh | null;

  if (!session) {
    return { ok: false, reason: "missing_token" };
  }

  const now = Date.now();
  if (
    session.providerAccessToken &&
    session.providerExpiresAtMs &&
    session.providerExpiresAtMs - now > 60_000
  ) {
    return { ok: true, accessToken: session.providerAccessToken, session };
  }

  if (!session.providerRefreshToken) {
    return { ok: false, reason: "reconsent_required" };
  }

  const clientId = process.env.GOOGLE_WEB_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    throw new Error("GOOGLE_WEB_CLIENT_ID and GOOGLE_CLIENT_SECRET required");
  }

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: "refresh_token",
      refresh_token: session.providerRefreshToken,
    }),
  });

  if (!res.ok) {
    return { ok: false, reason: "reconsent_required" };
  }

  const data = (await res.json()) as {
    access_token?: string;
    expires_in?: number;
  };

  if (!data.access_token) {
    return { ok: false, reason: "reconsent_required" };
  }

  const expiresInSec =
    typeof data.expires_in === "number" && data.expires_in > 0
      ? data.expires_in
      : 3600;

  const updated: SessionWithDriveRefresh = {
    ...session,
    providerAccessToken: data.access_token,
    providerExpiresAtMs: now + expiresInSec * 1000,
  };

  const redis = getRedis();
  const ttl = await redis.ttl(`auth:sess:${sid}`);
  await redis.set(
    `auth:sess:${sid}`,
    encryptSession(updated),
    "EX",
    ttl > 0 ? ttl : SESSION_TTL_SEC,
  );

  return { ok: true, accessToken: data.access_token, session: updated };
}
