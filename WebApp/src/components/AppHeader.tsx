"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { clearExpensesEtagCache } from "@/lib/expensesClient";

const NAV_LINKS = [
  { href: "/", label: "Dashboard" },
  { href: "/expenses", label: "Expenses" },
  { href: "/income", label: "Income" },
  // { href: "/categories", label: "Categories" },
  // { href: "/settings", label: "Settings" },
];

type Props = {
  userName?: string;
  userEmail?: string;
};

type SessionUser = {
  name?: string;
  email?: string;
};

export function AppHeader({ userName, userEmail }: Props) {
  const pathname = usePathname();
  const router = useRouter();
  const [signingOut, setSigningOut] = useState(false);
  const [fetchedUser, setFetchedUser] = useState<SessionUser | null>(null);
  const [hiddenState, setHiddenState] = useState<{
    pathname: string;
    hidden: boolean;
  }>({ pathname, hidden: false });

  const lastScrollYByPathRef = useRef<{ pathname: string; y: number }>({
    pathname,
    y: 0,
  });
  const tickingRef = useRef(false);

  const isLoginPage = pathname === "/login";
  const headerHidden = hiddenState.pathname === pathname && hiddenState.hidden;

  useEffect(() => {
    if (isLoginPage) return;

    const onScroll = () => {
      if (tickingRef.current) return;
      tickingRef.current = true;

      window.requestAnimationFrame(() => {
        const currentY = Math.max(0, window.scrollY);
        const prev = lastScrollYByPathRef.current;
        const prevY = prev.pathname === pathname ? prev.y : currentY;
        const delta = currentY - prevY;

        setHiddenState((curr) => {
          const currHidden = curr.pathname === pathname && curr.hidden;
          let nextHidden = currHidden;

          if (currentY <= 16) {
            nextHidden = false;
          } else if (delta > 2 && currentY > 24) {
            nextHidden = true;
          } else if (delta < -6) {
            nextHidden = false;
          }

          if (curr.pathname === pathname && curr.hidden === nextHidden) {
            return curr;
          }
          return { pathname, hidden: nextHidden };
        });

        lastScrollYByPathRef.current = { pathname, y: currentY };
        tickingRef.current = false;
      });
    };

    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      tickingRef.current = false;
    };
  }, [isLoginPage, pathname]);

  useEffect(() => {
    if (isLoginPage || (userName && userEmail)) return;

    let cancelled = false;
    fetch("/api/auth/session", { credentials: "include", cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data?.authenticated && data?.user) {
          setFetchedUser({ name: data.user.name, email: data.user.email });
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [isLoginPage, userName, userEmail, pathname]);

  if (isLoginPage) {
    return null;
  }

  const displayName = userName ?? fetchedUser?.name;
  const displayEmail = userEmail ?? fetchedUser?.email;

  const handleSignOut = async () => {
    setSigningOut(true);
    try {
      clearExpensesEtagCache();
      setFetchedUser(null);
      await fetch("/api/auth/session", {
        method: "DELETE",
        credentials: "include",
      });
      router.replace("/login");
      router.refresh();
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <header
      className={`fixed inset-x-0 top-0 z-20 border-b border-slate-200 bg-white transition-transform duration-200 ease-out will-change-transform ${
        headerHidden ? "-translate-y-full pointer-events-none" : "translate-y-0"
      }`}
    >
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
        <div className="flex items-center gap-6">
          <Link
            href="/"
            className="text-base font-semibold tracking-tight text-slate-900"
          >
            Pocket Ledger
          </Link>

          <nav className="flex items-center gap-1">
            {NAV_LINKS.map((link) => {
              const isActive =
                link.href === "/"
                  ? pathname === "/"
                  : link.href === "/expenses"
                    ? pathname === "/expenses"
                    : pathname === link.href ||
                      pathname.startsWith(`${link.href}/`);

              return (
                <Link
                  key={link.href}
                  href={link.href}
                  className={`rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                    isActive
                      ? "bg-slate-900 text-white"
                      : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                  }`}
                >
                  {link.label}
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="flex items-center gap-3">
          {(displayName || displayEmail) && (
            <div className="hidden text-right sm:block">
              {displayName && (
                <div className="text-xs font-medium text-slate-900">
                  {displayName}
                </div>
              )}
              {displayEmail && (
                <div className="text-[11px] text-slate-500">{displayEmail}</div>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={() => void handleSignOut()}
            disabled={signingOut}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
          >
            {signingOut ? "Signing out..." : "Sign Out"}
          </button>
        </div>
      </div>
    </header>
  );
}
