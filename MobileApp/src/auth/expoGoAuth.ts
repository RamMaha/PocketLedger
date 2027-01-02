import * as AuthSession from "expo-auth-session";
import * as WebBrowser from "expo-web-browser";
import { saveAuthState, type StoredMobileSession } from "./storage";

WebBrowser.maybeCompleteAuthSession();

const API_BASE = "https://pocket-ledger-repo.vercel.app";

type SessionExchangeResponse = StoredMobileSession & {
  authenticated?: boolean;
  accessToken?: string;
  error?: string;
};

function extractIdToken(callbackUrl: string): {
  idToken: string | null;
  authError: string | null;
} {
  try {
    const parsed = new URL(callbackUrl);
    const hashParams = new URLSearchParams(parsed.hash.replace(/^#/, ""));
    const idToken =
      hashParams.get("id_token") ?? parsed.searchParams.get("id_token");
    const authError =
      hashParams.get("auth_error") ?? parsed.searchParams.get("auth_error");
    return { idToken, authError };
  } catch {
    const [, hashPart = ""] = callbackUrl.split("#");
    const hashParams = new URLSearchParams(hashPart);
    return {
      idToken: hashParams.get("id_token"),
      authError: hashParams.get("auth_error"),
    };
  }
}

export async function signInWithGoogleExpoGo(): Promise<StoredMobileSession> {
  const returnUrl = AuthSession.makeRedirectUri({ path: "auth" });
  const authUrl = `${API_BASE}/api/auth/google/mobile?returnUrl=${encodeURIComponent(returnUrl)}`;

  const result = await WebBrowser.openAuthSessionAsync(authUrl, returnUrl);
  if (result.type !== "success" || !result.url) {
    throw new Error("Google sign-in was cancelled.");
  }

  const { idToken, authError } = extractIdToken(result.url);
  if (authError) {
    throw new Error(`Google sign-in failed (${authError}).`);
  }
  if (!idToken) {
    throw new Error("Missing Google ID token in callback.");
  }

  const res = await fetch(`${API_BASE}/api/auth/session`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-client": "mobile",
    },
    body: JSON.stringify({ credential: idToken }),
  });

  const data = (await res.json().catch(() => ({}))) as SessionExchangeResponse;
  if (!res.ok || !data.accessToken) {
    throw new Error(data.error || `Session exchange failed (${res.status}).`);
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
