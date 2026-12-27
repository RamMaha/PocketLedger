"use client";

import Script from "next/script";
import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { sanitizeNextPath } from "@/lib/safeRedirect";

declare global {
  interface Window {
    google?: {
      accounts: {
        id: {
          initialize: (config: {
            client_id: string;
            callback: (response: { credential?: string }) => void;
          }) => void;
          renderButton: (
            parent: HTMLElement,
            options: Record<string, string | number>,
          ) => void;
        };
      };
    };
  }
}

type Props = {
  fallbackRedirectTo?: string;
  staleCookieDetected?: boolean;
};

export function GoogleLoginButton({
  fallbackRedirectTo = "/expenses",
  staleCookieDetected = false,
}: Props) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const buttonRef = useRef<HTMLDivElement | null>(null);

  const [scriptReady, setScriptReady] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const rawNext = searchParams.get("next");
  const redirectTo = sanitizeNextPath(rawNext ?? fallbackRedirectTo);

  // Clear stale el_sid cookie once on mount if the server flagged it as invalid
  useEffect(() => {
    if (!staleCookieDetected) return;
    void fetch("/api/auth/session/clear", {
      method: "POST",
      credentials: "include",
    });
  }, [staleCookieDetected]);

  useEffect(() => {
    const clientId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
    if (!scriptReady || !clientId || !buttonRef.current || !window.google) {
      return;
    }

    window.google.accounts.id.initialize({
      client_id: clientId,
      callback: async (response) => {
        if (!response.credential) {
          setError("No Google credential returned.");
          return;
        }

        setLoading(true);
        setError(null);

        try {
          // Ensure any prior expired/revoked cookie is cleared before minting a new session
          if (staleCookieDetected) {
            await fetch("/api/auth/session/clear", {
              method: "POST",
              credentials: "include",
            }).catch(() => {});
          }

          const res = await fetch("/api/auth/session", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            credentials: "include",
            body: JSON.stringify({ credential: response.credential }),
          });

          if (!res.ok) {
            const body = await res.json().catch(() => ({}));
            throw new Error(body.error ?? "Sign-in failed");
          }

          router.replace(redirectTo);
          router.refresh();
        } catch (err) {
          setError(err instanceof Error ? err.message : "Authentication error");
        } finally {
          setLoading(false);
        }
      },
    });

    buttonRef.current.innerHTML = "";
    window.google.accounts.id.renderButton(buttonRef.current, {
      theme: "outline",
      size: "large",
      width: 320,
      text: "signin_with",
    });
  }, [scriptReady, redirectTo, router, staleCookieDetected]);

  return (
    <div className="flex flex-col items-center gap-3">
      <Script
        src="https://accounts.google.com/gsi/client"
        strategy="afterInteractive"
        onLoad={() => setScriptReady(true)}
      />
      <div ref={buttonRef} />
      {staleCookieDetected && !error && (
        <p className="text-xs text-amber-700">
          Previous session expired — please sign in again.
        </p>
      )}
      {loading && (
        <p className="text-sm text-slate-600">
          Verifying and caching session...
        </p>
      )}
      {error && <p className="text-sm text-red-600">{error}</p>}
    </div>
  );
}
