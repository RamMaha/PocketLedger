import * as SecureStore from "expo-secure-store";

const TOKEN_KEY = "pl_mobile_bearer_token";
const SESSION_KEY = "pl_mobile_session";

export type StoredMobileSession = {
  user: {
    userId: string;
    email: string;
    name?: string;
    picture?: string;
  };
  role: "owner" | "editor" | "viewer";
  canEdit: boolean;
  canManageMembers: boolean;
  ledgerUserId: string;
  expiresAtMs?: number;
};

export async function saveAuthState(
  token: string,
  session: StoredMobileSession,
): Promise<void> {
  await SecureStore.setItemAsync(TOKEN_KEY, token);
  await SecureStore.setItemAsync(SESSION_KEY, JSON.stringify(session));
}

export async function getBearerToken(): Promise<string | null> {
  return SecureStore.getItemAsync(TOKEN_KEY);
}

export async function getCachedSession(): Promise<StoredMobileSession | null> {
  const raw = await SecureStore.getItemAsync(SESSION_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as StoredMobileSession;
  } catch {
    return null;
  }
}

export async function clearAuthState(): Promise<void> {
  await SecureStore.deleteItemAsync(TOKEN_KEY);
  await SecureStore.deleteItemAsync(SESSION_KEY);
}
