import { NextRequest, NextResponse } from "next/server";
import { getAuthSessionFromCache, SESSION_COOKIE_NAME } from "@/lib/authCache";
import { bumpSheetRevisionAndInvalidateCache } from "@/lib/sheetRevision";
import { createServiceAccountSheetsClient } from "@/lib/sheetsExpenses";
import { resolveLedgerAccess } from "@/lib/sheetsPermissions";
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

async function authenticateIncomeItem(req: NextRequest) {
  const sessionId = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  if (!sessionId) {
    return {
      error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
    };
  }

  const session = await getAuthSessionFromCache();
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

  const access = await resolveLedgerAccess(session);
  return { session, access, spreadsheetId };
}

async function findIncomeRowIndex(
  sheets: ReturnType<typeof createServiceAccountSheetsClient>,
  spreadsheetId: string,
  userId: string,
  id: string,
): Promise<{ rowNumber: number; row: string[] } | null> {
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: `${INCOME_TAB}!A2:I`,
  });
  const rows = (res.data.values ?? []) as string[][];
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i] ?? [];
    if ((row[0] ?? "").trim() === id && (row[1] ?? "").trim() === userId) {
      return { rowNumber: i + 2, row };
    }
  }
  return null;
}

export async function PUT(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await authenticateIncomeItem(req);
  if ("error" in auth) return auth.error;

  if (!auth.access.canEdit) {
    return NextResponse.json(
      { error: "View-only access. Cannot update income entries." },
      { status: 403 },
    );
  }

  const { id } = await context.params;
  const incomeId = decodeURIComponent(id).trim();
  if (!incomeId) {
    return NextResponse.json({ error: "Missing income id" }, { status: 400 });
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

  try {
    const targetUserId = auth.access.ledgerUserId;
    const sheets = createServiceAccountSheetsClient();
    const match = await findIncomeRowIndex(
      sheets,
      auth.spreadsheetId,
      targetUserId,
      incomeId,
    );
    if (!match) {
      return NextResponse.json({ error: "Income not found" }, { status: 404 });
    }

    const currency =
      sanitizeCell(
        String(body.currency ?? match.row[4] ?? "AED"),
      ).toUpperCase() || "AED";
    const source = sanitizeCell(String(body.source ?? ""));
    const note = sanitizeCell(String(body.note ?? ""));
    const createdAt = (match.row[8] ?? "").trim() || new Date().toISOString();

    const updatedRow = [
      incomeId,
      targetUserId,
      date,
      amount.toFixed(2),
      currency,
      accountType,
      source,
      note,
      createdAt,
    ];

    await sheets.spreadsheets.values.update({
      spreadsheetId: auth.spreadsheetId,
      range: `${INCOME_TAB}!A${match.rowNumber}:I${match.rowNumber}`,
      valueInputOption: "RAW",
      requestBody: { values: [updatedRow] },
    });

    const rev = await bumpSheetRevisionAndInvalidateCache({
      spreadsheetId: auth.spreadsheetId,
      userId: targetUserId,
      sheets,
    });

    return NextResponse.json(
      { rev, item: rowToIncome(updatedRow) },
      { status: 200 },
    );
  } catch (err) {
    console.error("PUT /api/income/[id] failed:", err);
    return NextResponse.json(
      { error: "Failed to update income entry" },
      { status: 502 },
    );
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await authenticateIncomeItem(req);
  if ("error" in auth) return auth.error;

  if (!auth.access.canEdit) {
    return NextResponse.json(
      { error: "View-only access. Cannot delete income entries." },
      { status: 403 },
    );
  }

  const { id } = await context.params;
  const incomeId = decodeURIComponent(id).trim();
  if (!incomeId) {
    return NextResponse.json({ error: "Missing income id" }, { status: 400 });
  }

  try {
    const targetUserId = auth.access.ledgerUserId;
    const sheets = createServiceAccountSheetsClient();
    const match = await findIncomeRowIndex(
      sheets,
      auth.spreadsheetId,
      targetUserId,
      incomeId,
    );
    if (!match) {
      return NextResponse.json({ error: "Income not found" }, { status: 404 });
    }

    const meta = await sheets.spreadsheets.get({
      spreadsheetId: auth.spreadsheetId,
      fields: "sheets.properties(sheetId,title)",
    });
    const sheetId = meta.data.sheets?.find(
      (s) => s.properties?.title === INCOME_TAB,
    )?.properties?.sheetId;

    if (sheetId !== undefined) {
      await sheets.spreadsheets.batchUpdate({
        spreadsheetId: auth.spreadsheetId,
        requestBody: {
          requests: [
            {
              deleteDimension: {
                range: {
                  sheetId,
                  dimension: "ROWS",
                  startIndex: match.rowNumber - 1,
                  endIndex: match.rowNumber,
                },
              },
            },
          ],
        },
      });
    } else {
      await sheets.spreadsheets.values.clear({
        spreadsheetId: auth.spreadsheetId,
        range: `${INCOME_TAB}!A${match.rowNumber}:I${match.rowNumber}`,
      });
    }

    const rev = await bumpSheetRevisionAndInvalidateCache({
      spreadsheetId: auth.spreadsheetId,
      userId: targetUserId,
      sheets,
    });

    return NextResponse.json({ rev, deletedId: incomeId }, { status: 200 });
  } catch (err) {
    console.error("DELETE /api/income/[id] failed:", err);
    return NextResponse.json(
      { error: "Failed to delete income entry" },
      { status: 502 },
    );
  }
}
