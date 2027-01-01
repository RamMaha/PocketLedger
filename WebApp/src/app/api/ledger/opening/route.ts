import { NextRequest } from "next/server";
import { bumpSheetRevisionAndInvalidateCache } from "@/lib/sheetRevision";
import { createServiceAccountSheetsClient } from "@/lib/sheetsExpenses";
import { resolveLedgerAccess } from "@/lib/sheetsPermissions";
import type { OpeningLedger } from "@/lib/ledgerSummary";
import { getSessionFromRequest } from "@/lib/requestAuth";
import { corsJson, handleCorsOptions } from "@/lib/cors";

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

export async function OPTIONS(req: NextRequest) {
  return handleCorsOptions(req);
}

async function authenticateOpening(req: NextRequest) {
  const session = await getSessionFromRequest(req);
  if (!session) {
    return {
      error: corsJson(req, { error: "Unauthorized" }, { status: 401 }),
    };
  }

  const spreadsheetId = process.env.GOOGLE_SHEET_ID;
  if (!spreadsheetId) {
    return {
      error: corsJson(
        req,
        { error: "Server sheet configuration missing" },
        { status: 500 },
      ),
    };
  }

  const access = await resolveLedgerAccess(session);
  return { session, access, spreadsheetId };
}

export async function GET(req: NextRequest) {
  const auth = await authenticateOpening(req);
  if ("error" in auth) return auth.error;

  try {
    const sheets = createServiceAccountSheetsClient();
    const res = await sheets.spreadsheets.values.get({
      spreadsheetId: auth.spreadsheetId,
      range: `${OPENING_TAB}!A2:G`,
    });

    const rows = (res.data.values ?? []) as string[][];
    const match = rows.find(
      (row) => (row[0] ?? "").trim() === auth.access.ledgerUserId,
    );

    return corsJson(
      req,
      { opening: match ? rowToOpening(match) : null },
      { status: 200, headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (err) {
    console.error("GET /api/ledger/opening failed:", err);
    return corsJson(
      req,
      { error: "Failed to load opening ledger" },
      { status: 502 },
    );
  }
}

export async function PUT(req: NextRequest) {
  const auth = await authenticateOpening(req);
  if ("error" in auth) return auth.error;

  if (!auth.access.canEdit) {
    return corsJson(
      req,
      { error: "View-only access. Cannot update opening ledger." },
      { status: 403 },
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
    return corsJson(req, { error: "Invalid JSON body" }, { status: 400 });
  }

  const openingDate = String(body.openingDate ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(openingDate)) {
    return corsJson(
      req,
      { error: "openingDate must be in YYYY-MM-DD format" },
      { status: 400 },
    );
  }

  const cashOpening = Number(body.cashOpening ?? 0);
  const bankOpening = Number(body.bankOpening ?? 0);
  if (!Number.isFinite(cashOpening) || cashOpening < 0) {
    return corsJson(
      req,
      { error: "cashOpening must be a non-negative number" },
      { status: 400 },
    );
  }
  if (!Number.isFinite(bankOpening) || bankOpening < 0) {
    return corsJson(
      req,
      { error: "bankOpening must be a non-negative number" },
      { status: 400 },
    );
  }

  const currency =
    sanitizeCell(String(body.currency ?? "AED")).toUpperCase() || "AED";
  const nowIso = new Date().toISOString();
  const targetUserId = auth.access.ledgerUserId;

  try {
    const sheets = createServiceAccountSheetsClient();
    const existingRes = await sheets.spreadsheets.values.get({
      spreadsheetId: auth.spreadsheetId,
      range: `${OPENING_TAB}!A:G`,
    });

    const rows = (existingRes.data.values ?? []) as string[][];
    const rowIndex = rows.findIndex(
      (row, idx) => idx > 0 && (row[0] ?? "").trim() === targetUserId,
    );

    const createdAt =
      rowIndex !== -1 && (rows[rowIndex][5] ?? "").trim()
        ? (rows[rowIndex][5] ?? "").trim()
        : nowIso;

    const recordRow = [
      targetUserId,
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
        spreadsheetId: auth.spreadsheetId,
        range: `${OPENING_TAB}!A${rowNumber}:G${rowNumber}`,
        valueInputOption: "RAW",
        requestBody: { values: [recordRow] },
      });
    } else {
      await sheets.spreadsheets.values.append({
        spreadsheetId: auth.spreadsheetId,
        range: `${OPENING_TAB}!A:G`,
        valueInputOption: "RAW",
        insertDataOption: "INSERT_ROWS",
        requestBody: { values: [recordRow] },
      });
    }

    const rev = await bumpSheetRevisionAndInvalidateCache({
      spreadsheetId: auth.spreadsheetId,
      userId: targetUserId,
      sheets,
    });

    return corsJson(
      req,
      { rev, opening: rowToOpening(recordRow) },
      { status: 200 },
    );
  } catch (err) {
    console.error("PUT /api/ledger/opening failed:", err);
    return corsJson(
      req,
      { error: "Failed to save opening ledger" },
      { status: 502 },
    );
  }
}
