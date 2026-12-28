import { NextRequest, NextResponse } from "next/server";
import { getAuthSessionFromCache, SESSION_COOKIE_NAME } from "@/lib/authCache";
import { bumpSheetRevisionAndInvalidateCache } from "@/lib/sheetRevision";
import { createServiceAccountSheetsClient } from "@/lib/sheetsExpenses";
import type { OpeningLedger } from "@/lib/ledgerSummary";

const OPENING_TAB = process.env.GOOGLE_SHEET_OPENING_TAB || "opening_ledger";

function sanitizeCell(value: string): string {
  const trimmed = value.trim();
  if (/^[=+\-@\t\r]/.test(trimmed)) {
    return `'${trimmed}`;
  }
  return trimmed;
}

function rowToOpening(row: string[]): OpeningLedger {
  return {
    userId: (row[0] ?? "").trim(),
    openingDate: (row[1] ?? "").trim(),
    cashOpening: Number(row[2] ?? 0) || 0,
    bankOpening: Number(row[3] ?? 0) || 0,
    currency: (row[4] ?? "AED").trim().toUpperCase() || "AED",
    updatedAt: (row[6] ?? row[5] ?? "").trim() || undefined,
  };
}

async function getAuthenticatedUserId(
  req: NextRequest,
): Promise<string | null> {
  const sessionId = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  if (!sessionId) return null;
  const session = await getAuthSessionFromCache(sessionId);
  return session?.userId ?? null;
}

export async function GET(req: NextRequest) {
  const userId = await getAuthenticatedUserId(req);
  if (!userId) {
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
    const sheets = createServiceAccountSheetsClient();
    const res = await sheets.spreadsheets.values.get({
      spreadsheetId,
      range: `${OPENING_TAB}!A2:G`,
    });

    const rows = (res.data.values ?? []) as string[][];
    const match = rows.find((row) => (row[0] ?? "").trim() === userId);

    return NextResponse.json(
      { opening: match ? rowToOpening(match) : null },
      { status: 200, headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (err) {
    console.error("GET /api/ledger/opening failed:", err);
    return NextResponse.json(
      { error: "Failed to load opening ledger" },
      { status: 502 },
    );
  }
}

export async function PUT(req: NextRequest) {
  const userId = await getAuthenticatedUserId(req);
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const spreadsheetId = process.env.GOOGLE_SHEET_ID;
  if (!spreadsheetId) {
    return NextResponse.json(
      { error: "Server sheet configuration missing" },
      { status: 500 },
    );
  }

  let body: {
    openingDate?: string;
    cashOpening?: number | string;
    bankOpening?: number | string;
    currency?: string;
  };

  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const openingDate = String(body.openingDate ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(openingDate)) {
    return NextResponse.json(
      { error: "openingDate must be in YYYY-MM-DD format" },
      { status: 400 },
    );
  }

  const cashOpening = Number(body.cashOpening ?? 0);
  const bankOpening = Number(body.bankOpening ?? 0);
  if (!Number.isFinite(cashOpening) || cashOpening < 0) {
    return NextResponse.json(
      { error: "cashOpening must be a non-negative number" },
      { status: 400 },
    );
  }
  if (!Number.isFinite(bankOpening) || bankOpening < 0) {
    return NextResponse.json(
      { error: "bankOpening must be a non-negative number" },
      { status: 400 },
    );
  }

  const currency =
    sanitizeCell(String(body.currency ?? "AED")).toUpperCase() || "AED";
  const nowIso = new Date().toISOString();

  try {
    const sheets = createServiceAccountSheetsClient();
    const existingRes = await sheets.spreadsheets.values.get({
      spreadsheetId,
      range: `${OPENING_TAB}!A:G`,
    });

    const rows = (existingRes.data.values ?? []) as string[][];
    const rowIndex = rows.findIndex(
      (row, idx) => idx > 0 && (row[0] ?? "").trim() === userId,
    );

    const createdAt =
      rowIndex !== -1 && (rows[rowIndex][5] ?? "").trim()
        ? (rows[rowIndex][5] ?? "").trim()
        : nowIso;

    const recordRow = [
      userId,
      openingDate,
      cashOpening.toFixed(2),
      bankOpening.toFixed(2),
      currency,
      createdAt,
      nowIso,
    ];

    if (rowIndex !== -1) {
      const rowNumber = rowIndex + 1;
      await sheets.spreadsheets.values.update({
        spreadsheetId,
        range: `${OPENING_TAB}!A${rowNumber}:G${rowNumber}`,
        valueInputOption: "RAW",
        requestBody: { values: [recordRow] },
      });
    } else {
      await sheets.spreadsheets.values.append({
        spreadsheetId,
        range: `${OPENING_TAB}!A:G`,
        valueInputOption: "RAW",
        insertDataOption: "INSERT_ROWS",
        requestBody: { values: [recordRow] },
      });
    }

    const rev = await bumpSheetRevisionAndInvalidateCache({
      spreadsheetId,
      userId,
      sheets,
    });

    return NextResponse.json(
      { rev, opening: rowToOpening(recordRow) },
      { status: 200 },
    );
  } catch (err) {
    console.error("PUT /api/ledger/opening failed:", err);
    return NextResponse.json(
      { error: "Failed to save opening ledger" },
      { status: 502 },
    );
  }
}
