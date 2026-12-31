import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { verifyGoogleIdToken } from "@/lib/googleAuth";
import {
  attachSessionCookie,
  clearSessionCookie,
  getAuthSessionFromCookie,
  SESSION_TTL_SEC,
  type CachedAuthSession,
} from "@/lib/authCache";
import {
  listAllPermissions,
  resolveLedgerAccess,
} from "@/lib/sheetsPermissions";
import { signMobileSessionToken } from "@/lib/mobileToken";
import { getSessionFromRequest } from "@/lib/requestAuth";

const CreateSessionSchema = z
  .object({
    credential: z.string().min(20),
  })
  .strict();

const ALLOWED_ORIGINS = new Set([
  "http://localhost:8081",
  "http://127.0.0.1:8081",
  "https://pocket-ledger-repo.vercel.app",
]);

function withCorsHeaders(req: NextRequest, res: NextResponse): NextResponse {
  const origin = req.headers.get("origin");
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    res.headers.set("Access-Control-Allow-Origin", origin);
    res.headers.set("Vary", "Origin");
  }
  res.headers.set(
    "Access-Control-Allow-Methods",
    "GET,POST,PATCH,DELETE,OPTIONS",
  );
  res.headers.set(
    "Access-Control-Allow-Headers",
    "Content-Type,Authorization,x-client",
  );
  res.headers.set("Access-Control-Max-Age", "86400");
  return res;
}

export async function OPTIONS(req: NextRequest) {
  return withCorsHeaders(req, new NextResponse(null, { status: 204 }));
}

export async function POST(req: NextRequest) {
  const parsed = CreateSessionSchema.safeParse(
    await req.json().catch(() => null),
  );
  if (!parsed.success) {
    return withCorsHeaders(
      req,
      NextResponse.json(
        { error: "Invalid credential payload" },
        { status: 400 },
      ),
    );
  }

  let profile;
  try {
    profile = await verifyGoogleIdToken(parsed.data.credential);
  } catch {
    return withCorsHeaders(
      req,
      NextResponse.json(
        { error: "Google token verification failed" },
        { status: 401 },
      ),
    );
  }

  if (!profile) {
    return withCorsHeaders(
      req,
      NextResponse.json(
        { error: "Unverified Google account" },
        { status: 401 },
      ),
    );
  }

  const normalizedEmail = profile.email.toLowerCase();
  const allowlist = (process.env.ALLOWED_GOOGLE_EMAILS ?? "")
    .split(",")
    .map((v) => v.trim().toLowerCase())
    .filter(Boolean);

  if (allowlist.length > 0 && !allowlist.includes(normalizedEmail)) {
    const permissions = await listAllPermissions().catch(() => []);
    const isSharedMember = permissions.some(
      (p) => p.memberEmail.toLowerCase() === normalizedEmail,
    );
    if (!isSharedMember) {
      return withCorsHeaders(
        req,
        NextResponse.json({ error: "Account not authorized" }, { status: 403 }),
      );
    }
  }

  const existing = await getAuthSessionFromCookie();
  const payload: CachedAuthSession = {
    userId: profile.userId,
    email: profile.email,
    name: profile.name,
    picture: profile.picture,
    googleIdTokenExpMs: profile.expMs,
    providerAccessToken:
      existing?.userId === profile.userId
        ? existing.providerAccessToken
        : undefined,
    providerExpiresAtMs:
      existing?.userId === profile.userId
        ? existing.providerExpiresAtMs
        : undefined,
    providerRefreshToken:
      existing?.userId === profile.userId
        ? existing.providerRefreshToken
        : undefined,
    createdAtMs: Date.now(),
  };

  const access = await resolveLedgerAccess(payload);
  const isMobileClient =
    req.headers.get("x-client")?.toLowerCase() === "mobile";
  const mobileAuth = isMobileClient ? signMobileSessionToken(payload) : null;

  const res = NextResponse.json({
    authenticated: true,
    user: {
      userId: profile.userId,
      email: profile.email,
      name: profile.name,
      picture: profile.picture,
    },
    role: access.role,
    canEdit: access.canEdit,
    canManageMembers: access.canManageMembers,
    ledgerUserId: access.ledgerUserId,
    ...(mobileAuth
      ? {
          accessToken: mobileAuth.token,
          expiresAtMs: mobileAuth.expiresAtMs,
        }
      : {}),
  });

  if (!isMobileClient) {
    attachSessionCookie(res, payload, SESSION_TTL_SEC);
  }
  return withCorsHeaders(req, res);
}

export async function GET(req: NextRequest) {
  const session = await getSessionFromRequest(req);
  if (!session) {
    return withCorsHeaders(
      req,
      NextResponse.json({ authenticated: false }, { status: 401 }),
    );
  }

  const access = await resolveLedgerAccess(session);

  return withCorsHeaders(
    req,
    NextResponse.json({
      authenticated: true,
      user: {
        userId: session.userId,
        email: session.email,
        name: session.name,
        picture: session.picture,
      },
      role: access.role,
      canEdit: access.canEdit,
      canManageMembers: access.canManageMembers,
      ledgerUserId: access.ledgerUserId,
    }),
  );
}

export async function DELETE(req: NextRequest) {
  const res = NextResponse.json({ authenticated: false });
  clearSessionCookie(res);
  return withCorsHeaders(req, res);
}
