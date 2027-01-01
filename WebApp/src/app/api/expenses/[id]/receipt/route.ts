import { NextRequest, NextResponse } from "next/server";
import { Readable } from "node:stream";
import { getSessionFromRequest } from "@/lib/requestAuth";
import { updateExpenseReceiptInSheet } from "@/lib/sheetsExpenses";
import { resolveLedgerAccess } from "@/lib/sheetsPermissions";
import { getValidDriveAccessToken } from "@/lib/googleDriveToken";
import {
  ALLOWED_RECEIPT_MIME_TYPES,
  MAX_RECEIPT_BYTES,
  getUserReceiptStream,
  uploadReceiptToUserDrive,
} from "@/lib/driveReceipts";
import { corsJson, handleCorsOptions, withCorsHeaders } from "@/lib/cors";

const DRIVE_AUTH_URL = "/api/auth/google/drive?returnTo=/expenses";

function sanitizeFileName(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]/g, "_") || "receipt";
}

export async function OPTIONS(req: NextRequest) {
  return handleCorsOptions(req);
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const session = await getSessionFromRequest(req);
  if (!session) {
    return corsJson(req, { error: "Unauthorized" }, { status: 401 });
  }

  const access = await resolveLedgerAccess(session);
  if (!access.canEdit) {
    return corsJson(
      req,
      { error: "View-only access. Cannot upload receipts." },
      { status: 403 },
    );
  }

  const tokenRes = await getValidDriveAccessToken();
  if (!tokenRes.ok) {
    return corsJson(
      req,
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
    return corsJson(
      req,
      { error: "Missing multipart file field 'file'" },
      { status: 400 },
    );
  }

  if (!ALLOWED_RECEIPT_MIME_TYPES.has(file.type)) {
    return corsJson(
      req,
      { error: "Unsupported file type. Use JPG, PNG, WEBP, or PDF." },
      { status: 415 },
    );
  }

  if (file.size <= 0 || file.size > MAX_RECEIPT_BYTES) {
    return corsJson(
      req,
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

    return corsJson(
      req,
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
    return corsJson(req, { error: message }, { status: 502 });
  }
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  void context;
  const session = await getSessionFromRequest(req);
  if (!session) {
    return corsJson(req, { error: "Unauthorized" }, { status: 401 });
  }

  const fileId = req.nextUrl.searchParams.get("fileId")?.trim();
  if (!fileId) {
    return corsJson(req, { error: "Missing fileId" }, { status: 400 });
  }

  const tokenRes = await getValidDriveAccessToken();
  if (!tokenRes.ok) {
    return corsJson(
      req,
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
    const access = await resolveLedgerAccess(session);
    const { meta, stream } = await getUserReceiptStream(
      tokenRes.accessToken,
      fileId,
    );

    const ownerId = meta.appProperties?.userId;
    if (
      ownerId &&
      ownerId !== access.ledgerUserId &&
      ownerId !== session.userId
    ) {
      return corsJson(req, { error: "Forbidden" }, { status: 403 });
    }

    const mimeType = meta.mimeType || "application/octet-stream";
    const safeName = sanitizeFileName(meta.name || "receipt");
    const disposition =
      req.nextUrl.searchParams.get("download") === "1"
        ? "attachment"
        : "inline";

    const webStream = Readable.toWeb(stream) as ReadableStream<Uint8Array>;

    const res = new NextResponse(webStream, {
      status: 200,
      headers: {
        "Content-Type": mimeType,
        "Content-Disposition": `${disposition}; filename="${safeName}"`,
        "Cache-Control": "private, max-age=300",
      },
    });
    return withCorsHeaders(req, res);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to fetch receipt";
    return corsJson(req, { error: message }, { status: 502 });
  }
}
