import { google } from "googleapis";

export type ExpenseRecord = {
  id: string;
  userId: string;
  amount: number;
  currency: string;
  category: string;
  merchant: string;
  note: string;
  date: string;
  paymentMethod: string;
  clientRequestId: string;
  createdAt: string;
  updatedAt: string;
  deletedAt: string;
  receiptFileId?: string;
  receiptMimeType?: string;
  receiptName?: string;
};

export function createServiceAccountSheetsClient() {
  const email = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL;
  const privateKey = process.env.GOOGLE_PRIVATE_KEY?.replace(/\\n/g, "\n");

  if (!email || !privateKey) {
    throw new Error(
      "GOOGLE_SERVICE_ACCOUNT_EMAIL and GOOGLE_PRIVATE_KEY are required",
    );
  }

  const auth = new google.auth.JWT({
    email,
    key: privateKey,
    scopes: ["https://www.googleapis.com/auth/spreadsheets"],
  });

  return google.sheets({ version: "v4", auth });
}

export function rowToExpense(r: string[]): ExpenseRecord {
  return {
    id: r[0] ?? "",
    userId: r[1] ?? "",
    amount: Number(r[2] ?? 0),
    currency: (r[3] ?? "USD").toUpperCase(),
    category: r[4] ?? "",
    merchant: r[5] ?? "",
    note: r[6] ?? "",
    date: r[7] ?? "",
    paymentMethod: r[8] ?? "card",
    clientRequestId: r[9] ?? "",
    createdAt: r[10] ?? "",
    updatedAt: r[11] ?? "",
    deletedAt: r[12] ?? "",
    receiptFileId: r[13] ?? "",
    receiptMimeType: r[14] ?? "",
    receiptName: r[15] ?? "",
  };
}

export async function updateExpenseReceiptInSheet(params: {
  expenseId: string;
  userId: string;
  receiptFileId: string;
  receiptMimeType: string;
  receiptName: string;
}): Promise<{ rowNumber: number; updatedAt: string }> {
  const spreadsheetId = process.env.GOOGLE_SHEET_ID;
  if (!spreadsheetId) {
    throw new Error("GOOGLE_SHEET_ID is required");
  }

  const sheetTab = process.env.GOOGLE_SHEET_TAB || "Expenses";
  const sheets = createServiceAccountSheetsClient();

  const listRes = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: `${sheetTab}!A:B`,
  });

  const rows = listRes.data.values ?? [];
  const rowIndex = rows.findIndex(
    (row, idx) =>
      idx > 0 && row[0] === params.expenseId && row[1] === params.userId,
  );

  if (rowIndex === -1) {
    throw new Error("Expense row not found or access denied");
  }

  const rowNumber = rowIndex + 1;
  const updatedAt = new Date().toISOString();

  await sheets.spreadsheets.values.batchUpdate({
    spreadsheetId,
    requestBody: {
      valueInputOption: "RAW",
      data: [
        {
          range: `${sheetTab}!L${rowNumber}`,
          values: [[updatedAt]],
        },
        {
          range: `${sheetTab}!N${rowNumber}:P${rowNumber}`,
          values: [
            [params.receiptFileId, params.receiptMimeType, params.receiptName],
          ],
        },
      ],
    },
  });

  return { rowNumber, updatedAt };
}
