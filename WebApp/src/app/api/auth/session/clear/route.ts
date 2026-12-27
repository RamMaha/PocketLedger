import { NextRequest, NextResponse } from "next/server";
import {
  deleteAuthSessionFromCache,
  SESSION_COOKIE_NAME,
} from "@/lib/authCache";

export async function POST(req: NextRequest) {
  const sid = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  if (sid) {
    await deleteAuthSessionFromCache(sid).catch(() => {});
  }

  const res = NextResponse.json({ cleared: true });
  res.cookies.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
  return res;
}
