import { NextRequest } from "next/server";
import {
  getAuthSessionFromCache,
  type CachedAuthSession,
} from "@/lib/authCache";
import { verifyMobileSessionToken } from "@/lib/mobileToken";

export function extractBearerToken(req: NextRequest): string | null {
  const header = req.headers.get("authorization");
  if (!header) return null;
  const [scheme, token] = header.trim().split(/\s+/);
  if (scheme?.toLowerCase() !== "bearer" || !token) return null;
  return token;
}

export async function getSessionFromRequest(
  req: NextRequest,
): Promise<CachedAuthSession | null> {
  const bearer = extractBearerToken(req);
  if (bearer) {
    return verifyMobileSessionToken(bearer);
  }
  return getAuthSessionFromCache();
}
