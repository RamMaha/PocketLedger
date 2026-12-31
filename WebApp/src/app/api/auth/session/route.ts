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

const CreateSessionSchema = z
  .object({
    credential: z.string().min(20),
  })
  .strict();

export async function POST(req: NextRequest) {
  const parsed = CreateSessionSchema.safeParse(
    await req.json().catch(() => null),
  );
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid credential payload" },
      { status: 400 },
    );
  }

  let profile;
  try {
    profile = await verifyGoogleIdToken(parsed.data.credential);
  } catch {
    return NextResponse.json(
      { error: "Google token verification failed" },
      { status: 401 },
    );
  }

  if (!profile) {
    return NextResponse.json(
      { error: "Unverified Google account" },
      { status: 401 },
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
      return NextResponse.json(
        { error: "Account not authorized" },
        { status: 403 },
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
  });

  attachSessionCookie(res, payload, SESSION_TTL_SEC);
  return res;
}

export async function GET() {
  const session = await getAuthSessionFromCookie();
  if (!session) {
    return NextResponse.json({ authenticated: false }, { status: 401 });
  }

  const access = await resolveLedgerAccess(session);

  return NextResponse.json({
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
  });
}

export async function DELETE() {
  const res = NextResponse.json({ authenticated: false });
  clearSessionCookie(res);
  return res;
}
