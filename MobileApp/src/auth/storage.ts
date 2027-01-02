import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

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

const memoryFallback = new Map<string, string>();

function getWebStorage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export async function getItemAsync(key: string): Promise<string | null> {
  if (Platform.OS === "web") {
    const storage = getWebStorage();
    if (storage) return storage.getItem(key);
    return memoryFallback.get(key) ?? null;
  }
  return SecureStore.getItemAsync(key);
}

export async function setItemAsync(key: string, value: string): Promise<void> {
  if (Platform.OS === "web") {
    const storage = getWebStorage();
    if (storage) {
      storage.setItem(key, value);
      return;
    }
    memoryFallback.set(key, value);
    return;
  }
  await SecureStore.setItemAsync(key, value);
}

export async function deleteItemAsync(key: string): Promise<void> {
  if (Platform.OS === "web") {
    const storage = getWebStorage();
    if (storage) {
      storage.removeItem(key);
    }
    memoryFallback.delete(key);
    return;
  }
  await SecureStore.deleteItemAsync(key);
}

export async function saveAuthState(
  token: string,
  session: StoredMobileSession,
): Promise<void> {
  await setItemAsync(TOKEN_KEY, token);
  await setItemAsync(SESSION_KEY, JSON.stringify(session));
}

export async function getBearerToken(): Promise<string | null> {
  return getItemAsync(TOKEN_KEY);
}

export async function getCachedSession(): Promise<StoredMobileSession | null> {
  const raw = await getItemAsync(SESSION_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as StoredMobileSession;
  } catch {
    return null;
  }
}

export async function clearAuthState(): Promise<void> {
  await deleteItemAsync(TOKEN_KEY);
  await deleteItemAsync(SESSION_KEY);
}
