import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getAuthSessionFromCache, SESSION_COOKIE_NAME } from "@/lib/authCache";
import { bumpSheetRevisionAndInvalidateCache } from "@/lib/sheetRevision";
import { createServiceAccountSheetsClient } from "@/lib/sheetsExpenses";
import type { IncomeEntry } from "@/lib/ledgerSummary";

const INCOME_TAB = process.env.GOOGLE_SHEET_INCOME_TAB || "income";

function sanitizeCell(value: string): string {
  const trimmed = value.trim();
  if (/^[=+\-@\t\r]/.test(trimmed)) {
    return `'${trimmed}`;
  }
  return trimmed;
}

function normalizeAccountType(raw: unknown): "Cash" | "Bank" | null {
  const v = String(raw ?? "")
    .trim()
    .toLowerCase();
  if (v === "cash") return "Cash";
  if (v === "bank" || v === "account" || v === "bank account") return "Bank";
  return null;
}

function rowToIncome(row: string[]): IncomeEntry {
  return {
    id: (row[0] ?? "").trim(),
    userId: (row[1] ?? "").trim(),
    date: (row[2] ?? "").trim(),
    amount: Number(row[3] ?? 0) || 0,
    currency: (row[4] ?? "AED").trim().toUpperCase() || "AED",
    accountType: normalizeAccountType(row[5]) ?? "Bank",
    source: (row[6] ?? "").trim() || undefined,
    note: (row[7] ?? "").trim() || undefined,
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

  const month = req.nextUrl.searchParams.get("month")?.trim();

  try {
    const sheets = createServiceAccountSheetsClient();
    const res = await sheets.spreadsheets.values.get({
      spreadsheetId,
      range: `${INCOME_TAB}!A2:I`,
    });

    const rows = (res.data.values ?? []) as string[][];
    const items = rows
      .filter(
        (row) => (row[0] ?? "").trim() && (row[1] ?? "").trim() === userId,
      )
      .map(rowToIncome)
      .filter((item) => (!month ? true : item.date.startsWith(month)))
      .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));

    return NextResponse.json(
      { count: items.length, items },
      { status: 200, headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (err) {
    console.error("GET /api/income failed:", err);
    return NextResponse.json(
      { error: "Failed to load income entries" },
      { status: 502 },
    );
  }
}

export async function POST(req: NextRequest) {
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
    date?: string;
    amount?: number | string;
    currency?: string;
    accountType?: "Cash" | "Bank" | string;
    source?: string;
    note?: string;
  };

  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const date = String(body.date ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return NextResponse.json(
      { error: "date must be in YYYY-MM-DD format" },
      { status: 400 },
    );
  }

  const amount = Number(body.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    return NextResponse.json(
      { error: "amount must be a positive number" },
      { status: 400 },
    );
  }

  const accountType = normalizeAccountType(body.accountType);
  if (!accountType) {
    return NextResponse.json(
      { error: "accountType must be 'Cash' or 'Bank'" },
      { status: 400 },
    );
  }

  const currency =
    sanitizeCell(String(body.currency ?? "AED")).toUpperCase() || "AED";
  const source = sanitizeCell(String(body.source ?? ""));
  const note = sanitizeCell(String(body.note ?? ""));
  const id = crypto.randomUUID();
  const createdAt = new Date().toISOString();

  const newRow = [
    id,
    userId,
    date,
    amount.toFixed(2),
    currency,
    accountType,
    source,
    note,
    createdAt,
  ];

  try {
    const sheets = createServiceAccountSheetsClient();
    await sheets.spreadsheets.values.append({
      spreadsheetId,
      range: `${INCOME_TAB}!A:I`,
      valueInputOption: "RAW",
      insertDataOption: "INSERT_ROWS",
      requestBody: { values: [newRow] },
    });

    const rev = await bumpSheetRevisionAndInvalidateCache({
      spreadsheetId,
      userId,
      sheets,
    });

    return NextResponse.json(
      { rev, item: rowToIncome(newRow) },
      { status: 201 },
    );
  } catch (err) {
    console.error("POST /api/income failed:", err);
    return NextResponse.json(
      { error: "Failed to save income entry" },
      { status: 502 },
    );
  }
}
