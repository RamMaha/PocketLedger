"use client";

import Script from "next/script";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { sanitizeNextPath } from "@/lib/safeRedirect";

declare global {
  interface Window {
    google?: {
      accounts: {
        id: {
          initialize: (config: {
            client_id: string;
            use_fedcm_for_prompt?: boolean;
            callback: (response: { credential?: string }) => void;
          }) => void;
          renderButton: (
            parent: HTMLElement,
            options: Record<string, string | number>,
          ) => void;
          cancel?: () => void;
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
  const [initAttempt, setInitAttempt] = useState(0);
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
    const container = buttonRef.current;
    if (!scriptReady || !clientId || !container || !window.google) {
      return;
    }

    try {
      window.google.accounts.id.initialize({
        client_id: clientId,
        use_fedcm_for_prompt: false,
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
            setError(
              err instanceof Error ? err.message : "Authentication error",
            );
          } finally {
            setLoading(false);
          }
        },
      });

      container.replaceChildren();
      window.google.accounts.id.renderButton(container, {
        theme: "outline",
        size: "large",
        width: 320,
        text: "signin_with",
      });
    } catch {
      const fallbackBtn = document.createElement("button");
      fallbackBtn.type = "button";
      fallbackBtn.className =
        "rounded-lg border border-red-300 bg-red-50 px-4 py-2 text-xs font-medium text-red-700 hover:bg-red-100";
      fallbackBtn.textContent = "Google Sign-In blocked — click to retry";
      fallbackBtn.onclick = () => {
        window.google?.accounts?.id.cancel?.();
        setScriptReady(Boolean(window.google?.accounts?.id));
        setInitAttempt((prev) => prev + 1);
      };
      container.replaceChildren(fallbackBtn);
    }
  }, [scriptReady, initAttempt, redirectTo, router, staleCookieDetected]);

  const handleRetryInit = useCallback(() => {
    setError(null);
    window.google?.accounts?.id.cancel?.();
    setScriptReady(Boolean(window.google?.accounts?.id));
    setInitAttempt((prev) => prev + 1);
  }, []);

  return (
    <div className="flex flex-col items-center gap-3">
      <Script
        src="https://accounts.google.com/gsi/client"
        strategy="afterInteractive"
        onReady={() => setScriptReady(true)}
        onError={() =>
          setError(
            "Unable to load Google Sign-In script. Check blockers or network access.",
          )
        }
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
      {error && (
        <div className="flex flex-col items-center gap-2 text-center">
          <p className="text-sm text-red-600">{error}</p>
          <button
            type="button"
            onClick={handleRetryInit}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            Retry Google Sign-In
          </button>
        </div>
      )}
    </div>
  );
}
