import crypto from "node:crypto";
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

const META_REV_CACHE_TTL_SEC = 5; // Shields meta!A2:B2 from 12s burst polling
const USER_EXPENSES_CACHE_TTL_SEC = 300; // Keyed by rev, invalidated on write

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
  const redis = getRedis();
  const revCacheKey = `sheets:meta:rev:${spreadsheetId}`;

  const cachedRev = await redis.get(revCacheKey);
  if (cachedRev) {
    return cachedRev;
  }

  const sheets = createServiceAccountSheetsClient();
  console.log("sheetId:", JSON.stringify(spreadsheetId));
  const metaRes = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: "meta!A2:B2",
  });

  const rev = String(metaRes.data.values?.[0]?.[0] ?? "0").trim() || "0";
  await redis.set(revCacheKey, rev, "EX", META_REV_CACHE_TTL_SEC);
  return rev;
}

async function getUserExpensesByRevision(
  spreadsheetId: string,
  userId: string,
  rev: string,
): Promise<ExpenseRecord[]> {
  const redis = getRedis();
  const cacheKey = `sheets:expenses:${spreadsheetId}:${userId}:rev:${rev}`;

  const cachedJson = await redis.get(cacheKey);
  if (cachedJson) {
    try {
      return JSON.parse(cachedJson) as ExpenseRecord[];
    } catch {
      await redis.del(cacheKey);
    }
  }

  const sheets = createServiceAccountSheetsClient();
  const rowsRes = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: "expenses!A2:P",
  });

  const rows = (rowsRes.data.values ?? []) as string[][];

  const items = rows
    .filter((r) => r.length > 0 && r[0])
    .map(rowToExpense)
    .filter((item) => item.userId === userId && !item.deletedAt)
    .sort((a, b) => {
      if (a.date !== b.date) return a.date < b.date ? 1 : -1;
      return a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0;
    });

  await redis.set(
    cacheKey,
    JSON.stringify(items),
    "EX",
    USER_EXPENSES_CACHE_TTL_SEC,
  );
  return items;
}

export async function GET(req: NextRequest) {
  const sessionId = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  if (!sessionId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const session = await getAuthSessionFromCache(sessionId);
  console.log("auth session:", {
    sessionId: sessionId.slice(0, 8) + "...",
    userId: session?.userId,
    email: (session as { email?: string } | null)?.email,
  });
  if (!session) {
    return NextResponse.json(
      { error: "Session expired or invalid" },
      { status: 401 },
    );
  }

  const spreadsheetId = process.env.GOOGLE_SHEET_ID;
  if (!spreadsheetId) {
    return NextResponse.json(
      { error: "Server sheet configuration missing" },
      { status: 500 },
    );
  }

  try {
    const rev = await getCurrentSheetRevision(spreadsheetId);
    const items = await getUserExpensesByRevision(
      spreadsheetId,
      session.userId,
      rev,
    );
    const etag = computeUserEtag(session.userId, rev, items);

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

const IDEMPOTENCY_TTL_SEC = 60 * 60 * 24; // 24h

function sanitizeSheetCell(value: string): string {
  const trimmed = value.trim();
  // Prevent Google Sheets formula injection (=, +, -, @, tab, CR)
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

async function parseCreatePayload(
  req: NextRequest,
): Promise<CreateExpenseBody> {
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
      date: getString("date"),
      merchant: getString("merchant"),
      paymentMethod: getString("paymentMethod"),
      note: getString("note"),
      receipt,
    };
  }

  return (await req.json()) as CreateExpenseBody;
}

export async function POST(req: NextRequest) {
  const sessionId = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  if (!sessionId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const session = await getAuthSessionFromCache(sessionId);
  if (!session) {
    return NextResponse.json(
      { error: "Session expired or invalid" },
      { status: 401 },
    );
  }

  const spreadsheetId = process.env.GOOGLE_SHEET_ID;
  if (!spreadsheetId) {
    return NextResponse.json(
      { error: "Server sheet configuration missing" },
      { status: 500 },
    );
  }

  const redis = getRedis();
  const idempotencyKey = req.headers.get("idempotency-key")?.trim();
  const idemCacheKey = idempotencyKey
    ? `idem:expense:create:${session.userId}:${idempotencyKey}`
    : null;

  if (idemCacheKey) {
    const cached = await redis.get(idemCacheKey);
    if (cached) {
      return NextResponse.json(JSON.parse(cached), { status: 200 });
    }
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

  let receiptFileId = "";
  let receiptMimeType = "";
  let receiptName = "";

  if (body.receipt) {
    const driveAuth = await getValidDriveAccessToken(sessionId);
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
        userId: session.userId,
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

  // Column order must match your rowToExpense() mapping in @/lib/sheetsExpenses
  const newRow = [
    id, // A: id
    session.userId, // B: userId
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

    // 1. Append the new expense row
    await sheets.spreadsheets.values.append({
      spreadsheetId,
      range: "expenses!A:P",
      valueInputOption: "RAW",
      insertDataOption: "INSERT_ROWS",
      requestBody: {
        values: [newRow],
      },
    });

    // 2. Bump meta!A2:B2 revision so all clients invalidate ETag / 304 cache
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

    // 3. Invalidate cached rev and prior user expenses cache
    await redis.del(
      `sheets:meta:rev:${spreadsheetId}`,
      `sheets:expenses:${spreadsheetId}:${session.userId}:rev:${currentRev}`,
    );

    const responsePayload = {
      rev: nextRev,
      item: rowToExpense(newRow),
    };

    if (idemCacheKey) {
      await redis.set(
        idemCacheKey,
        JSON.stringify(responsePayload),
        "EX",
        IDEMPOTENCY_TTL_SEC,
      );
    }

    return NextResponse.json(responsePayload, { status: 201 });
  } catch (err) {
    console.error("POST /api/expenses failed:", err);
    return NextResponse.json(
      { error: "Failed to save expense to ledger" },
      { status: 502 },
    );
  }
}
