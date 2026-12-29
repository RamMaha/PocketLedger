import crypto from "node:crypto";
import { cookies } from "next/headers";
import type { NextResponse } from "next/server";

export const SESSION_COOKIE_NAME = "el_sid";
export const SESSION_TTL_SEC = 60 * 60 * 24 * 7; // 7 days

export type CachedAuthSession = {
  userId: string;
  email: string;
  name: string;
  picture?: string;
  googleIdTokenExpMs: number;
  providerAccessToken?: string;
  providerExpiresAtMs?: number;
  providerRefreshToken?: string;
  createdAtMs: number;
};

const ALG = "aes-256-gcm";

function getEncryptionKey(): Buffer {
  const hex = process.env.TOKEN_CACHE_ENCRYPTION_KEY ?? "";
  const key = Buffer.from(hex, "hex");
  if (key.length !== 32) {
    throw new Error("TOKEN_CACHE_ENCRYPTION_KEY must be a 64-char hex string");
  }
  return key;
}

export function encryptSession(data: CachedAuthSession): string {
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALG, key, iv);
  const enc = Buffer.concat([
    cipher.update(JSON.stringify(data), "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("base64url")}.${tag.toString("base64url")}.${enc.toString("base64url")}`;
}

export function decryptSession(blob: string): CachedAuthSession | null {
  try {
    const [ivB64, tagB64, bodyB64] = blob.split(".");
    if (!ivB64 || !tagB64 || !bodyB64) return null;

    const key = getEncryptionKey();
    const decipher = crypto.createDecipheriv(
      ALG,
      key,
      Buffer.from(ivB64, "base64url"),
    );
    decipher.setAuthTag(Buffer.from(tagB64, "base64url"));

    const plain = Buffer.concat([
      decipher.update(Buffer.from(bodyB64, "base64url")),
      decipher.final(),
    ]).toString("utf8");

    const parsed = JSON.parse(plain) as CachedAuthSession;
    if (
      parsed.googleIdTokenExpMs &&
      Date.now() > parsed.googleIdTokenExpMs + 86_400_000
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function attachSessionCookie(
  res: NextResponse,
  payload: CachedAuthSession,
  maxAgeSec = SESSION_TTL_SEC,
): void {
  res.cookies.set(SESSION_COOKIE_NAME, encryptSession(payload), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: maxAgeSec,
  });
}

export function clearSessionCookie(res: NextResponse): void {
  res.cookies.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
}

export async function getAuthSessionFromCookie(): Promise<CachedAuthSession | null> {
  const store = await cookies();
  const raw = store.get(SESSION_COOKIE_NAME)?.value;
  if (!raw) return null;
  return decryptSession(raw);
}

// Compatibility wrappers if other callers still pass a sid
export async function getAuthSessionFromCache(): Promise<CachedAuthSession | null> {
  return getAuthSessionFromCookie();
}

export async function deleteAuthSessionFromCache(): Promise<void> {
  const store = await cookies();
  store.delete(SESSION_COOKIE_NAME);
}

export async function saveAuthSessionToCache(
  payload: CachedAuthSession,
  ttlSec = SESSION_TTL_SEC,
): Promise<string> {
  const store = await cookies();
  store.set(SESSION_COOKIE_NAME, encryptSession(payload), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: ttlSec,
  });
  return "cookie";
}
