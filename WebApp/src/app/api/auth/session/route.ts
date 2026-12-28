import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { verifyGoogleIdToken } from "@/lib/googleAuth";
import {
  deleteAuthSessionFromCache,
  getAuthSessionFromCache,
  saveAuthSessionToCache,
  SESSION_COOKIE_NAME,
  SESSION_TTL_SEC,
} from "@/lib/authCache";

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

  const allowlist = (process.env.ALLOWED_GOOGLE_EMAILS ?? "")
    .split(",")
    .map((v) => v.trim().toLowerCase())
    .filter(Boolean);

  if (
    allowlist.length > 0 &&
    !allowlist.includes(profile.email.toLowerCase())
  ) {
    return NextResponse.json(
      { error: "Account not authorized" },
      { status: 403 },
    );
  }

  const sessionId = await saveAuthSessionToCache({
    userId: profile.userId,
    email: profile.email,
    name: profile.name,
    picture: profile.picture,
    googleIdTokenExpMs: profile.expMs,
    createdAtMs: Date.now(),
  });

  const res = NextResponse.json({
    authenticated: true,
    user: {
      userId: profile.userId,
      email: profile.email,
      name: profile.name,
      picture: profile.picture,
    },
  });

  res.cookies.set(SESSION_COOKIE_NAME, sessionId, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_TTL_SEC,
  });

  return res;
}

export async function GET(req: NextRequest) {
  const sessionId = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  if (!sessionId) {
    return NextResponse.json({ authenticated: false }, { status: 401 });
  }

  const session = await getAuthSessionFromCache(sessionId);
  if (!session) {
    return NextResponse.json({ authenticated: false }, { status: 401 });
  }

  return NextResponse.json({
    authenticated: true,
    user: {
      userId: session.userId,
      email: session.email,
      name: session.name,
      picture: session.picture,
    },
  });
}

export async function DELETE(req: NextRequest) {
  const sessionId = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  if (sessionId) {
    await deleteAuthSessionFromCache(sessionId);
  }

  const res = NextResponse.json({ authenticated: false });
  res.cookies.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
  return res;
}
