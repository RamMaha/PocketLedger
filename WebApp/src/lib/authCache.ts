import crypto from "node:crypto";
import { getRedis } from "./redis";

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

    return JSON.parse(plain) as CachedAuthSession;
  } catch {
    return null;
  }
}

export async function saveAuthSessionToCache(
  payload: CachedAuthSession,
  ttlSec = SESSION_TTL_SEC,
): Promise<string> {
  const sessionId = crypto.randomUUID();
  const redis = getRedis();
  await redis.set(
    `auth:sess:${sessionId}`,
    encryptSession(payload),
    "EX",
    ttlSec,
  );
  return sessionId;
}

export async function getAuthSessionFromCache(
  sessionId: string,
): Promise<CachedAuthSession | null> {
  const redis = getRedis();
  const raw = await redis.get(`auth:sess:${sessionId}`);
  if (!raw) return null;
  return decryptSession(raw);
}

export async function deleteAuthSessionFromCache(
  sessionId: string,
): Promise<void> {
  const redis = getRedis();
  await redis.del(`auth:sess:${sessionId}`);
}
