import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  ALLOWED_RECEIPT_MIME_TYPES,
  MAX_RECEIPT_BYTES,
  uploadReceiptToUserDrive,
} from "@/lib/driveReceipts";
import { getValidDriveAccessToken } from "@/lib/googleDriveToken";
import {
  createServiceAccountSheetsClient,
  rowToExpense,
  type ExpenseRecord,
} from "@/lib/sheetsExpenses";
import { resolveLedgerAccess } from "@/lib/sheetsPermissions";
import { getSessionFromRequest } from "@/lib/requestAuth";

function computeUserEtag(
  userId: string,
  rev: string,
  items: ExpenseRecord[],
): string {
  const digest = crypto
    .createHash("sha256")
    .update(JSON.stringify(items))
    .digest("hex")
    .slice(0, 16);
  return `"${userId}:${rev}:${items.length}:${digest}"`;
}

function matchesIfNoneMatch(
  ifNoneMatchHeader: string | null,
  etag: string,
): boolean {
  if (!ifNoneMatchHeader) return false;
  const normalizedTarget = etag.replace(/^W\//, "");

  return ifNoneMatchHeader
    .split(",")
    .map((part) => part.trim())
    .some((candidate) => {
      if (candidate === "*") return true;
      return candidate.replace(/^W\//, "") === normalizedTarget;
    });
}

async function getCurrentSheetRevision(spreadsheetId: string): Promise<string> {
  const sheets = createServiceAccountSheetsClient();
  const metaRes = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: "meta!A2:B2",
  });

  return String(metaRes.data.values?.[0]?.[0] ?? "0").trim() || "0";
}

async function getUserExpensesByRevision(
  spreadsheetId: string,
  userId: string,
): Promise<ExpenseRecord[]> {
  const sheets = createServiceAccountSheetsClient();
  const rowsRes = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: "expenses!A2:P",
  });

  const rows = (rowsRes.data.values ?? []) as string[][];

  return rows
    .filter((r) => r.length > 0 && r[0])
    .map(rowToExpense)
    .filter((item) => item.userId === userId && !item.deletedAt)
    .sort((a, b) => {
      if (a.date !== b.date) return a.date < b.date ? 1 : -1;
      return a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0;
    });
}

export async function GET(req: NextRequest) {
  const session = await getSessionFromRequest(req);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const spreadsheetId = process.env.GOOGLE_SHEET_ID;
  if (!spreadsheetId) {
    return NextResponse.json(
      { error: "Server sheet configuration missing" },
      { status: 500 },
    );
  }

  try {
    const access = await resolveLedgerAccess(session);
    const rev = await getCurrentSheetRevision(spreadsheetId);
    const items = await getUserExpensesByRevision(
      spreadsheetId,
      access.ledgerUserId,
    );
    const etag = computeUserEtag(access.ledgerUserId, rev, items);

    if (matchesIfNoneMatch(req.headers.get("if-none-match"), etag)) {
      return new NextResponse(null, {
        status: 304,
        headers: {
          ETag: etag,
          "X-Sheet-Rev": rev,
          "Cache-Control": "private, no-cache",
          Vary: "Cookie, If-None-Match",
        },
      });
    }

    const searchParams = req.nextUrl.searchParams;
    const category = searchParams.get("category")?.trim();
    const month = searchParams.get("month")?.trim(); // YYYY-MM

    const filteredItems = items.filter((item) => {
      if (category && category !== "all" && item.category !== category) {
        return false;
      }
      if (month && !item.date.startsWith(month)) {
        return false;
      }
      return true;
    });

    return NextResponse.json(
      {
        rev,
        count: filteredItems.length,
        totalCount: items.length,
        items: filteredItems,
      },
      {
        status: 200,
        headers: {
          ETag: etag,
          "X-Sheet-Rev": rev,
          "Cache-Control": "private, no-cache",
          Vary: "Cookie, If-None-Match",
        },
      },
    );
  } catch (err) {
    console.error("GET /api/expenses failed:", err);
    return NextResponse.json(
      { error: "Failed to load expenses from ledger" },
      { status: 502 },
    );
  }
}

function sanitizeSheetCell(value: string): string {
  const trimmed = value.trim();
  if (/^[=+\-@\t\r]/.test(trimmed)) {
    return `'${trimmed}`;
  }
  return trimmed;
}

type CreateExpenseBody = {
  amount?: number | string;
  currency?: string;
  category?: string;
  date?: string;
  merchant?: string;
  paymentMethod?: string;
  note?: string;
  receipt?: File | null;
};

type FormDataLike = {
  get(name: string): FormDataEntryValue | null;
};

async function parseMultipartFields(req: NextRequest): Promise<{
  fields: Record<string, string | undefined>;
  receipt: File | null;
}> {
  const formData = (await req.formData()) as unknown as FormDataLike;
  const getString = (key: string): string | undefined => {
    const val = formData.get(key);
    return typeof val === "string" ? val : undefined;
  };
  const receiptEntry = formData.get("receipt");
  const receipt =
    receiptEntry instanceof File && receiptEntry.size > 0 ? receiptEntry : null;

  return {
    receipt,
    fields: {
      amount: getString("amount"),
      currency: getString("currency"),
      category: getString("category"),
      merchant: getString("merchant"),
      note: getString("note"),
      date: getString("date"),
      paymentMethod: getString("paymentMethod"),
      removeReceipt: getString("removeReceipt"),
    },
  };
}

async function parseCreatePayload(
  req: NextRequest,
): Promise<CreateExpenseBody> {
  const contentType = req.headers.get("content-type") ?? "";
  if (contentType.includes("multipart/form-data")) {
    const { fields, receipt } = await parseMultipartFields(req);
    return {
      amount: fields.amount,
      currency: fields.currency,
      category: fields.category,
      date: fields.date,
      merchant: fields.merchant,
      paymentMethod: fields.paymentMethod,
      note: fields.note,
      receipt,
    };
  }

  return (await req.json()) as CreateExpenseBody;
}

export async function POST(req: NextRequest) {
  const session = await getSessionFromRequest(req);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const access = await resolveLedgerAccess(session);
  if (!access.canEdit) {
    return NextResponse.json(
      { error: "View-only access. Cannot create expenses." },
      { status: 403 },
    );
  }

  const spreadsheetId = process.env.GOOGLE_SHEET_ID;
  if (!spreadsheetId) {
    return NextResponse.json(
      { error: "Server sheet configuration missing" },
      { status: 500 },
    );
  }

  let body: CreateExpenseBody;
  try {
    body = await parseCreatePayload(req);
  } catch {
    return NextResponse.json(
      { error: "Invalid request body" },
      { status: 400 },
    );
  }

  if (body.receipt) {
    if (body.receipt.size > MAX_RECEIPT_BYTES) {
      return NextResponse.json(
        { error: "Receipt file must be 10 MB or smaller" },
        { status: 400 },
      );
    }
    if (!ALLOWED_RECEIPT_MIME_TYPES.has(body.receipt.type)) {
      return NextResponse.json(
        { error: "Unsupported receipt format. Use JPEG, PNG, WebP, or PDF." },
        { status: 400 },
      );
    }
  }

  const amount = Number(body.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    return NextResponse.json(
      { error: "Amount must be a positive number" },
      { status: 400 },
    );
  }

  const category = sanitizeSheetCell(String(body.category ?? ""));
  if (!category) {
    return NextResponse.json(
      { error: "Category is required" },
      { status: 400 },
    );
  }

  const date = String(body.date ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return NextResponse.json(
      { error: "Date must be in YYYY-MM-DD format" },
      { status: 400 },
    );
  }

  const currency = sanitizeSheetCell(
    String(body.currency ?? "AED"),
  ).toUpperCase();
  const merchant = sanitizeSheetCell(String(body.merchant ?? ""));
  const paymentMethod = sanitizeSheetCell(
    String(body.paymentMethod ?? "Account Transfer"),
  );
  const note = sanitizeSheetCell(String(body.note ?? ""));

  const id = crypto.randomUUID();
  const nowIso = new Date().toISOString();
  const targetUserId = access.ledgerUserId;

  let receiptFileId = "";
  let receiptMimeType = "";
  let receiptName = "";

  if (body.receipt) {
    const driveAuth = await getValidDriveAccessToken();
    if (!driveAuth.ok) {
      return NextResponse.json(
        {
          error: "Connect Google Drive to upload receipts.",
          code: "DRIVE_RECONSENT_REQUIRED",
          authUrl: "/api/auth/google/drive?returnTo=/expenses",
        },
        { status: 409 },
      );
    }

    try {
      const buffer = Buffer.from(await body.receipt.arrayBuffer());
      const uploaded = await uploadReceiptToUserDrive({
        accessToken: driveAuth.accessToken,
        buffer,
        fileName: body.receipt.name || `receipt-${id}`,
        mimeType: body.receipt.type,
        expenseId: id,
        userId: targetUserId,
      });
      receiptFileId = uploaded.fileId;
      receiptMimeType = uploaded.mimeType;
      receiptName = uploaded.name;
    } catch (err) {
      console.error("POST /api/expenses receipt upload failed:", err);
      return NextResponse.json(
        { error: "Failed to upload receipt attachment" },
        { status: 502 },
      );
    }
  }

  const newRow = [
    id, // A: id
    targetUserId, // B: userId
    amount.toFixed(2), // C: amount
    currency, // D: currency
    category, // E: category
    merchant, // F: merchant
    note, // G: note
    date, // H: date
    paymentMethod, // I: paymentMethod
    id, // J: clientRequestId
    nowIso, // K: createdAt
    nowIso, // L: updatedAt
    "", // M: deletedAt
    receiptFileId, // N: receiptFileId
    receiptMimeType, // O: receiptMimeType
    receiptName, // P: receiptName
  ];

  try {
    const sheets = createServiceAccountSheetsClient();

    await sheets.spreadsheets.values.append({
      spreadsheetId,
      range: "expenses!A:P",
      valueInputOption: "RAW",
      insertDataOption: "INSERT_ROWS",
      requestBody: {
        values: [newRow],
      },
    });

    const metaRes = await sheets.spreadsheets.values.get({
      spreadsheetId,
      range: "meta!A2:B2",
    });
    const currentRev = Number(metaRes.data.values?.[0]?.[0] ?? "0") || 0;
    const nextRev = String(currentRev + 1);

    await sheets.spreadsheets.values.update({
      spreadsheetId,
      range: "meta!A2:B2",
      valueInputOption: "RAW",
      requestBody: {
        values: [[nextRev, nowIso]],
      },
    });

    return NextResponse.json(
      {
        rev: nextRev,
        item: rowToExpense(newRow),
      },
      { status: 201 },
    );
  } catch (err) {
    console.error("POST /api/expenses failed:", err);
    return NextResponse.json(
      { error: "Failed to save expense to ledger" },
      { status: 502 },
    );
  }
}
