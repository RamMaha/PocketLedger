import { NextRequest } from "next/server";
import { getSessionFromRequest } from "@/lib/requestAuth";
import {
  listMembersForOwner,
  removePermission,
  resolveLedgerAccess,
  upsertPermission,
} from "@/lib/sheetsPermissions";
import { corsJson, handleCorsOptions } from "@/lib/cors";

export async function OPTIONS(req: NextRequest) {
  return handleCorsOptions(req);
}

export async function GET(req: NextRequest) {
  const session = await getSessionFromRequest(req);
  if (!session) {
    return corsJson(req, { error: "Unauthorized" }, { status: 401 });
  }

  const access = await resolveLedgerAccess(session);
  if (!access.canManageMembers) {
    return corsJson(req, { error: "Forbidden" }, { status: 403 });
  }

  const members = await listMembersForOwner(session.userId);
  return corsJson(req, { members }, { status: 200 });
}

export async function POST(req: NextRequest) {
  const session = await getSessionFromRequest(req);
  if (!session) {
    return corsJson(req, { error: "Unauthorized" }, { status: 401 });
  }

  const access = await resolveLedgerAccess(session);
  if (!access.canManageMembers) {
    return corsJson(req, { error: "Forbidden" }, { status: 403 });
  }

  const body = (await req.json().catch(() => ({}))) as {
    email?: string;
    role?: string;
  };
  const email = (body.email ?? "").trim().toLowerCase();
  const role =
    body.role === "editor"
      ? "editor"
      : body.role === "viewer"
        ? "viewer"
        : null;

  if (!email || !email.includes("@")) {
    return corsJson(
      req,
      { error: "Enter a valid Google email." },
      { status: 400 },
    );
  }
  if (!role) {
    return corsJson(
      req,
      { error: "Role must be editor or viewer." },
      { status: 400 },
    );
  }
  if (email === (session.email ?? "").trim().toLowerCase()) {
    return corsJson(
      req,
      { error: "You are already the owner." },
      { status: 400 },
    );
  }

  const entry = await upsertPermission({
    ownerUserId: session.userId,
    memberEmail: email,
    role,
    addedBy: session.email ?? session.userId,
  });

  return corsJson(req, { member: entry }, { status: 201 });
}

export async function DELETE(req: NextRequest) {
  const session = await getSessionFromRequest(req);
  if (!session) {
    return corsJson(req, { error: "Unauthorized" }, { status: 401 });
  }

  const access = await resolveLedgerAccess(session);
  if (!access.canManageMembers) {
    return corsJson(req, { error: "Forbidden" }, { status: 403 });
  }

  const email = (req.nextUrl.searchParams.get("email") ?? "")
    .trim()
    .toLowerCase();
  if (!email) {
    return corsJson(
      req,
      { error: "Missing email query parameter." },
      { status: 400 },
    );
  }

  const removed = await removePermission(session.userId, email);
  if (!removed) {
    return corsJson(req, { error: "Member not found." }, { status: 404 });
  }

  return corsJson(req, { removed: true, email }, { status: 200 });
}
