import { cookies } from "next/headers";
import {
  getAuthSessionFromCache,
  SESSION_COOKIE_NAME,
  type CachedAuthSession,
} from "@/lib/authCache";

export type SessionCheckResult =
  | { status: "authenticated"; session: CachedAuthSession; sid: string }
  | { status: "missing" }
  | { status: "stale"; sid: string };

export async function checkServerSession(): Promise<SessionCheckResult> {
  const cookieStore = await cookies();
  const sid = cookieStore.get(SESSION_COOKIE_NAME)?.value;

  if (!sid) {
    return { status: "missing" };
  }

  const session = await getAuthSessionFromCache(sid);
  if (!session) {
    return { status: "stale", sid };
  }

  return { status: "authenticated", session, sid };
}
