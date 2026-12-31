import { NextRequest, NextResponse } from "next/server";
import { Readable } from "node:stream";
import { checkServerSession } from "@/lib/sessionGuard";
import { updateExpenseReceiptInSheet } from "@/lib/sheetsExpenses";
import { resolveLedgerAccess } from "@/lib/sheetsPermissions";
import { getValidDriveAccessToken } from "@/lib/googleDriveToken";
import {
  ALLOWED_RECEIPT_MIME_TYPES,
  MAX_RECEIPT_BYTES,
  getUserReceiptStream,
  uploadReceiptToUserDrive,
} from "@/lib/driveReceipts";

const DRIVE_AUTH_URL = "/api/auth/google/drive?returnTo=/expenses";

function sanitizeFileName(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]/g, "_") || "receipt";
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await checkServerSession();
  if (auth.status !== "authenticated") {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const access = await resolveLedgerAccess(auth.session);
  if (!access.canEdit) {
    return NextResponse.json(
      { error: "View-only access. Cannot upload receipts." },
      { status: 403 },
    );
  }

  const tokenRes = await getValidDriveAccessToken();
  if (!tokenRes.ok) {
    return NextResponse.json(
      {
        error: "Connect Google Drive to upload receipts.",
        code: "DRIVE_RECONSENT_REQUIRED",
        authUrl: DRIVE_AUTH_URL,
        needsDriveReconnect: true,
        reason: tokenRes.reason,
      },
      { status: 409 },
    );
  }

  const { id: expenseId } = await context.params;
  const formData = await req.formData().catch(() => null);
  const file = formData?.get("file");

  if (!(file instanceof File)) {
    return NextResponse.json(
      { error: "Missing multipart file field 'file'" },
      { status: 400 },
    );
  }

  if (!ALLOWED_RECEIPT_MIME_TYPES.has(file.type)) {
    return NextResponse.json(
      { error: "Unsupported file type. Use JPG, PNG, WEBP, or PDF." },
      { status: 415 },
    );
  }

  if (file.size <= 0 || file.size > MAX_RECEIPT_BYTES) {
    return NextResponse.json(
      { error: "File must be between 1 byte and 10 MB." },
      { status: 400 },
    );
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  const safeName = sanitizeFileName(file.name);
  const targetUserId = access.ledgerUserId;

  try {
    const uploaded = await uploadReceiptToUserDrive({
      accessToken: tokenRes.accessToken,
      buffer,
      fileName: safeName,
      mimeType: file.type,
      expenseId,
      userId: targetUserId,
    });

    const { updatedAt } = await updateExpenseReceiptInSheet({
      expenseId,
      userId: targetUserId,
      receiptFileId: uploaded.fileId,
      receiptMimeType: uploaded.mimeType,
      receiptName: uploaded.name,
    });

    return NextResponse.json(
      {
        expenseId,
        receiptFileId: uploaded.fileId,
        receiptMimeType: uploaded.mimeType,
        receiptName: uploaded.name,
        updatedAt,
      },
      { status: 201 },
    );
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to upload receipt";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  void context;
  const auth = await checkServerSession();
  if (auth.status !== "authenticated") {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const fileId = req.nextUrl.searchParams.get("fileId")?.trim();
  if (!fileId) {
    return NextResponse.json({ error: "Missing fileId" }, { status: 400 });
  }

  const tokenRes = await getValidDriveAccessToken();
  if (!tokenRes.ok) {
    return NextResponse.json(
      {
        error: "Connect Google Drive to view receipts.",
        code: "DRIVE_RECONSENT_REQUIRED",
        authUrl: DRIVE_AUTH_URL,
        needsDriveReconnect: true,
        reason: tokenRes.reason,
      },
      { status: 409 },
    );
  }

  try {
    const access = await resolveLedgerAccess(auth.session);
    const { meta, stream } = await getUserReceiptStream(
      tokenRes.accessToken,
      fileId,
    );

    const ownerId = meta.appProperties?.userId;
    if (
      ownerId &&
      ownerId !== access.ledgerUserId &&
      ownerId !== auth.session.userId
    ) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const mimeType = meta.mimeType || "application/octet-stream";
    const safeName = sanitizeFileName(meta.name || "receipt");
    const disposition =
      req.nextUrl.searchParams.get("download") === "1"
        ? "attachment"
        : "inline";

    const webStream = Readable.toWeb(stream) as ReadableStream<Uint8Array>;

    return new NextResponse(webStream, {
      status: 200,
      headers: {
        "Content-Type": mimeType,
        "Content-Disposition": `${disposition}; filename="${safeName}"`,
        "Cache-Control": "private, max-age=300",
      },
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to fetch receipt";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
