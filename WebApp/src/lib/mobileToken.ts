import crypto from "node:crypto";
import type { CachedAuthSession } from "@/lib/authCache";

const TOKEN_PREFIX = "plm1"; // PocketLedger mobile token v1
const MOBILE_TOKEN_TTL_SEC = 60 * 60 * 24 * 30; // 30 days

function getSecret(): string {
  const secret =
    process.env.MOBILE_TOKEN_SECRET ||
    process.env.SESSION_SECRET ||
    process.env.NEXTAUTH_SECRET;
  if (!secret) {
    throw new Error(
      "Missing MOBILE_TOKEN_SECRET (or SESSION_SECRET) environment variable",
    );
  }
  return secret;
}

export function signMobileSessionToken(
  session: CachedAuthSession,
  ttlSec = MOBILE_TOKEN_TTL_SEC,
): { token: string; expiresAtMs: number } {
  const expiresAtMs = Date.now() + ttlSec * 1000;
  const payload = Buffer.from(
    JSON.stringify({
      userId: session.userId,
      email: session.email,
      name: session.name,
      picture: session.picture,
      exp: expiresAtMs,
    }),
    "utf8",
  ).toString("base64url");

  const data = `${TOKEN_PREFIX}.${payload}`;
  const sig = crypto
    .createHmac("sha256", getSecret())
    .update(data)
    .digest("base64url");

  return { token: `${data}.${sig}`, expiresAtMs };
}

export function verifyMobileSessionToken(
  token: string,
): CachedAuthSession | null {
  try {
    const parts = token.split(".");
    if (parts.length !== 3 || parts[0] !== TOKEN_PREFIX) return null;

    const data = `${parts[0]}.${parts[1]}`;
    const expectedSig = crypto
      .createHmac("sha256", getSecret())
      .update(data)
      .digest("base64url");

    const sigBuf = Buffer.from(parts[2], "utf8");
    const expectedBuf = Buffer.from(expectedSig, "utf8");
    if (
      sigBuf.length !== expectedBuf.length ||
      !crypto.timingSafeEqual(sigBuf, expectedBuf)
    ) {
      return null;
    }

    const parsed = JSON.parse(
      Buffer.from(parts[1], "base64url").toString("utf8"),
    ) as {
      userId?: string;
      email?: string;
      name?: string;
      picture?: string;
      exp?: number;
    };

    if (!parsed.userId || !parsed.email || typeof parsed.exp !== "number") {
      return null;
    }
    if (Date.now() > parsed.exp) {
      return null;
    }

    return {
      userId: parsed.userId,
      email: parsed.email,
      name: parsed.name ?? parsed.email,
      picture: parsed.picture,
      googleIdTokenExpMs: parsed.exp,
      createdAtMs: Date.now(),
    };
  } catch {
    return null;
  }
}
