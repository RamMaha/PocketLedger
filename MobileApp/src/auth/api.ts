import {
  clearAuthState,
  getBearerToken,
  saveAuthState,
  type StoredMobileSession,
} from "./storage";

const BASE_URL = (process.env.EXPO_PUBLIC_API_BASE_URL ?? "").replace(
  /\/$/,
  "",
);

export async function exchangeGoogleCredential(
  credential: string,
): Promise<StoredMobileSession> {
  const res = await fetch(`${BASE_URL}/api/auth/session`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-client": "mobile",
    },
    body: JSON.stringify({ credential }),
  });

  const data = (await res.json().catch(() => ({}))) as StoredMobileSession & {
    accessToken?: string;
    expiresAtMs?: number;
    error?: string;
  };

  if (!res.ok || !data.accessToken) {
    throw new Error(data.error ?? `Mobile sign-in failed (${res.status})`);
  }

  const session: StoredMobileSession = {
    user: data.user,
    role: data.role,
    canEdit: data.canEdit,
    canManageMembers: data.canManageMembers,
    ledgerUserId: data.ledgerUserId,
    expiresAtMs: data.expiresAtMs,
  };

  await saveAuthState(data.accessToken, session);
  return session;
}

export async function refreshMobileSession(): Promise<StoredMobileSession | null> {
  const token = await getBearerToken();
  if (!token) return null;

  const res = await fetch(`${BASE_URL}/api/auth/session`, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });

  if (res.status === 401) {
    await clearAuthState();
    return null;
  }

  const data = (await res.json().catch(() => ({}))) as StoredMobileSession & {
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error ?? `Session check failed (${res.status})`);
  }

  await saveAuthState(token, data);
  return data;
}
