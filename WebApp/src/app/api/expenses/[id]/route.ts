import { NextRequest, NextResponse } from "next/server";
import { getAuthSessionFromCache, SESSION_COOKIE_NAME } from "@/lib/authCache";
import {
  ALLOWED_RECEIPT_MIME_TYPES,
  MAX_RECEIPT_BYTES,
  uploadReceiptToUserDrive,
} from "@/lib/driveReceipts";
import { getValidDriveAccessToken } from "@/lib/googleDriveToken";
import { getRedis } from "@/lib/redis";
import {
  createServiceAccountSheetsClient,
  rowToExpense,
  type ExpenseRecord,
} from "@/lib/sheetsExpenses";

const EXPENSES_RANGE = "expenses!A2:P"; // A-P columns for expenses data
const META_RANGE = "meta!A2:B2";
const ROW_WIDTH = 16; // A-P

type RouteContext = {
  params: Promise<{ id: string }>;
};

type PatchExpenseBody = {
  amount?: number | string;
  currency?: string;
  category?: string;
  merchant?: string;
  note?: string;
  date?: string;
  paymentMethod?: string;
  removeReceipt?: boolean | string;
  receipt?: File | null;
};

type MatchedRow = {
  sheetRowNumber: number; // 1-based row index in Google Sheets
  row: string[];
  expense: ExpenseRecord;
};

function normalizeCell(value: unknown): string {
  return String(value ?? "").trim();
}

async function authenticate(req: NextRequest) {
  const sessionId = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  if (!sessionId) {
    return {
      error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
    };
  }

  const session = await getAuthSessionFromCache(sessionId);
  if (!session?.userId) {
    return {
      error: NextResponse.json(
        { error: "Session expired or invalid" },
        { status: 401 },
      ),
    };
  }

  const spreadsheetId = process.env.GOOGLE_SHEET_ID;
  if (!spreadsheetId) {
    return {
      error: NextResponse.json(
        { error: "Server sheet configuration missing" },
        { status: 500 },
      ),
    };
  }

  return { session, sessionId, spreadsheetId };
}

async function parsePatchPayload(req: NextRequest): Promise<PatchExpenseBody> {
  const contentType = req.headers.get("content-type") ?? "";
  if (contentType.includes("multipart/form-data")) {
    const formData = await req.formData();
    const getString = (key: string): string | undefined => {
      const val = formData.get(key);
      return typeof val === "string" ? val : undefined;
    };
    const receiptEntry = formData.get("receipt");
    const receipt =
      receiptEntry instanceof File && receiptEntry.size > 0
        ? receiptEntry
        : null;

    return {
      amount: getString("amount"),
      currency: getString("currency"),
      category: getString("category"),
      merchant: getString("merchant"),
      note: getString("note"),
      date: getString("date"),
      paymentMethod: getString("paymentMethod"),
      removeReceipt: getString("removeReceipt"),
      receipt,
    };
  }

  return (await req.json()) as PatchExpenseBody;
}

async function findExpenseRow(
  spreadsheetId: string,
  lookupId: string,
  userId: string,
): Promise<MatchedRow | null> {
  const sheets = createServiceAccountSheetsClient();
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: EXPENSES_RANGE,
  });

  const rows = (res.data.values ?? []) as string[][];
  const target = lookupId.trim();

  for (let i = 0; i < rows.length; i++) {
    const rawRow = rows[i] ?? [];
    if (!normalizeCell(rawRow[0])) continue;

    const expense = rowToExpense(rawRow);
    const matchesId =
      normalizeCell(expense.id) === target ||
      normalizeCell(rawRow[0]) === target ||
      normalizeCell(expense.clientRequestId) === target ||
      normalizeCell(rawRow[9]) === target;

    if (!matchesId) continue;
    if (normalizeCell(expense.userId) !== userId) {
      return null;
    }

    const padded = Array.from({ length: ROW_WIDTH }, (_, idx) =>
      String(rawRow[idx] ?? ""),
    );

    return {
      sheetRowNumber: i + 2, // A2 is row 2
      row: padded,
      expense,
    };
  }

  return null;
}

async function bumpRevisionAndInvalidateCache(
  spreadsheetId: string,
  userId: string,
): Promise<string> {
  const sheets = createServiceAccountSheetsClient();
  const metaRes = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: META_RANGE,
  });

  const currentRevRaw = normalizeCell(metaRes.data.values?.[0]?.[0] ?? "0");
  const currentRevNum = Number.parseInt(currentRevRaw, 10);
  const nextRev = Number.isFinite(currentRevNum)
    ? String(currentRevNum + 1)
    : String(Date.now());
  const nowIso = new Date().toISOString();

  await sheets.spreadsheets.values.update({
    spreadsheetId,
    range: META_RANGE,
    valueInputOption: "USER_ENTERED",
    requestBody: {
      values: [[nextRev, nowIso]],
    },
  });

  const redis = getRedis();
  await redis.del(`sheets:meta:rev:${spreadsheetId}`);

  // Delete cached per-user revision entries without blocking on KEYS
  let cursor = "0";
  const prefix = `sheets:expenses:${spreadsheetId}:${userId}:rev:`;
  do {
    const [nextCursor, keys] = await redis.scan(
      cursor,
      "MATCH",
      `${prefix}*`,
      "COUNT",
      100,
    );
    cursor = nextCursor;
    if (keys.length > 0) {
      await redis.del(...keys);
    }
  } while (cursor !== "0");

  return nextRev;
}

export async function PATCH(req: NextRequest, context: RouteContext) {
  const auth = await authenticate(req);
  if ("error" in auth) return auth.error;

  const { id } = await context.params;
  if (!id?.trim()) {
    return NextResponse.json({ error: "Missing expense id" }, { status: 400 });
  }

  let body: PatchExpenseBody;
  try {
    body = await parsePatchPayload(req);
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

  try {
    const match = await findExpenseRow(
      auth.spreadsheetId,
      id,
      auth.session.userId,
    );

    if (!match || normalizeCell(match.row[12])) {
      return NextResponse.json({ error: "Expense not found" }, { status: 404 });
    }

    const updatedRow = [...match.row];

    if (body.amount !== undefined) {
      const parsedAmount = Number(body.amount);
      if (!Number.isFinite(parsedAmount) || parsedAmount < 0) {
        return NextResponse.json(
          { error: "Amount must be a non-negative number" },
          { status: 400 },
        );
      }
      updatedRow[2] = parsedAmount.toFixed(2);
    }
    if (body.currency !== undefined) {
      updatedRow[3] = body.currency.trim().toUpperCase();
    }
    if (body.category !== undefined) {
      updatedRow[4] = body.category.trim();
    }
    if (body.merchant !== undefined) {
      updatedRow[5] = body.merchant.trim();
    }
    if (body.note !== undefined) {
      updatedRow[6] = body.note.trim();
    }
    if (body.date !== undefined) {
      updatedRow[7] = body.date.trim();
    }
    if (body.paymentMethod !== undefined) {
      updatedRow[8] = body.paymentMethod.trim();
    }

    const shouldRemoveReceipt =
      body.removeReceipt === true ||
      String(body.removeReceipt ?? "").toLowerCase() === "true";

    if (body.receipt) {
      const driveAuth = await getValidDriveAccessToken(auth.sessionId);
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

      const buffer = Buffer.from(await body.receipt.arrayBuffer());
      const uploaded = await uploadReceiptToUserDrive({
        accessToken: driveAuth.accessToken,
        buffer,
        fileName: body.receipt.name || `receipt-${match.expense.id || id}`,
        mimeType: body.receipt.type,
        expenseId: match.expense.id || id,
        userId: auth.session.userId,
      });
      // Columns N, O, P (indices 13, 14, 15) — confirm against rowToExpense()
      updatedRow[13] = uploaded.fileId;
      updatedRow[14] = uploaded.mimeType;
      updatedRow[15] = uploaded.name;
    } else if (shouldRemoveReceipt) {
      updatedRow[13] = "";
      updatedRow[14] = "";
      updatedRow[15] = "";
    }

    const nowIso = new Date().toISOString();
    if (!normalizeCell(updatedRow[10])) {
      updatedRow[10] = nowIso.slice(0, 10);
    }
    updatedRow[11] = nowIso; // updatedAt

    const sheets = createServiceAccountSheetsClient();
    await sheets.spreadsheets.values.update({
      spreadsheetId: auth.spreadsheetId,
      range: `expenses!A${match.sheetRowNumber}:P${match.sheetRowNumber}`,
      valueInputOption: "USER_ENTERED",
      requestBody: {
        values: [updatedRow],
      },
    });

    const rev = await bumpRevisionAndInvalidateCache(
      auth.spreadsheetId,
      auth.session.userId,
    );

    return NextResponse.json(
      {
        rev,
        item: rowToExpense(updatedRow),
      },
      { status: 200 },
    );
  } catch (err) {
    console.error("PATCH /api/expenses/[id] failed:", err);
    return NextResponse.json(
      { error: "Failed to update expense" },
      { status: 502 },
    );
  }
}

export async function PUT(req: NextRequest, context: RouteContext) {
  return PATCH(req, context);
}

export async function DELETE(req: NextRequest, context: RouteContext) {
  const auth = await authenticate(req);
  if ("error" in auth) return auth.error;

  const { id } = await context.params;
  if (!id?.trim()) {
    return NextResponse.json({ error: "Missing expense id" }, { status: 400 });
  }

  try {
    const match = await findExpenseRow(
      auth.spreadsheetId,
      id,
      auth.session.userId,
    );

    if (!match || normalizeCell(match.row[12])) {
      return NextResponse.json({ error: "Expense not found" }, { status: 404 });
    }

    const nowIso = new Date().toISOString();
    const updatedRow = [...match.row];
    updatedRow[11] = nowIso; // updatedAt
    updatedRow[12] = nowIso; // deletedAt (soft delete)

    const sheets = createServiceAccountSheetsClient();
    await sheets.spreadsheets.values.update({
      spreadsheetId: auth.spreadsheetId,
      range: `expenses!A${match.sheetRowNumber}:P${match.sheetRowNumber}`,
      valueInputOption: "USER_ENTERED",
      requestBody: {
        values: [updatedRow],
      },
    });

    const rev = await bumpRevisionAndInvalidateCache(
      auth.spreadsheetId,
      auth.session.userId,
    );

    return NextResponse.json(
      {
        rev,
        deletedId: match.expense.id || id,
      },
      { status: 200 },
    );
  } catch (err) {
    console.error("DELETE /api/expenses/[id] failed:", err);
    return NextResponse.json(
      { error: "Failed to delete expense" },
      { status: 502 },
    );
  }
}
