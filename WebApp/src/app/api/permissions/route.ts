import { NextRequest, NextResponse } from "next/server";
import { checkServerSession } from "@/lib/sessionGuard";
import {
  listMembersForOwner,
  removePermission,
  resolveLedgerAccess,
  upsertPermission,
} from "@/lib/sheetsPermissions";

export async function GET() {
  const auth = await checkServerSession();
  if (auth.status !== "authenticated") {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const access = await resolveLedgerAccess(auth.session);
  if (!access.canManageMembers) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const members = await listMembersForOwner(auth.session.userId);
  return NextResponse.json({ members });
}

export async function POST(req: NextRequest) {
  const auth = await checkServerSession();
  if (auth.status !== "authenticated") {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const access = await resolveLedgerAccess(auth.session);
  if (!access.canManageMembers) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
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
    return NextResponse.json(
      { error: "Enter a valid Google email." },
      { status: 400 },
    );
  }
  if (!role) {
    return NextResponse.json(
      { error: "Role must be editor or viewer." },
      { status: 400 },
    );
  }
  if (email === (auth.session.email ?? "").trim().toLowerCase()) {
    return NextResponse.json(
      { error: "You are already the owner." },
      { status: 400 },
    );
  }

  const entry = await upsertPermission({
    ownerUserId: auth.session.userId,
    memberEmail: email,
    role,
    addedBy: auth.session.email ?? auth.session.userId,
  });

  return NextResponse.json({ member: entry }, { status: 201 });
}

export async function DELETE(req: NextRequest) {
  const auth = await checkServerSession();
  if (auth.status !== "authenticated") {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const access = await resolveLedgerAccess(auth.session);
  if (!access.canManageMembers) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const email = (req.nextUrl.searchParams.get("email") ?? "")
    .trim()
    .toLowerCase();
  if (!email) {
    return NextResponse.json(
      { error: "Missing email query parameter." },
      { status: 400 },
    );
  }

  const removed = await removePermission(auth.session.userId, email);
  if (!removed) {
    return NextResponse.json({ error: "Member not found." }, { status: 404 });
  }

  return NextResponse.json({ removed: true, email });
}
