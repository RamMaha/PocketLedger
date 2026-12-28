import { Suspense } from "react";
import { redirect } from "next/navigation";
import { GoogleLoginButton } from "@/components/GoogleLoginButton";
import { checkServerSession } from "@/lib/sessionGuard";
import { sanitizeNextPath } from "@/lib/safeRedirect";

export const instant = false;

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const { next } = await searchParams;
  const target = sanitizeNextPath(next);
  const check = await checkServerSession();

  if (check.status === "authenticated") {
    redirect(target);
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
      <section className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
        <h1 className="text-2xl font-semibold text-slate-900">Sign in</h1>
        <p className="mt-2 text-sm text-slate-600">
          Authenticate with Google to access your expenses dashboard.
        </p>
        <div className="mt-6">
          <Suspense
            fallback={<div className="h-10 w-80 rounded bg-slate-100" />}
          >
            <GoogleLoginButton
              fallbackRedirectTo={target}
              staleCookieDetected={check.status === "stale"}
            />
          </Suspense>
        </div>
      </section>
    </main>
  );
}
