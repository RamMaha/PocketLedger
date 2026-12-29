import type { sheets_v4 } from "googleapis";

export type SheetsClient = sheets_v4.Sheets;

export async function bumpSheetRevisionAndInvalidateCache(params: {
  spreadsheetId: string;
  userId: string;
  sheets: SheetsClient;
}): Promise<string> {
  const { spreadsheetId, sheets } = params;

  const metaRes = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: "meta!A2:B2",
  });

  const currentRevNum = Number(metaRes.data.values?.[0]?.[0] ?? "0") || 0;
  const nextRev = String(currentRevNum + 1);
  const nowIso = new Date().toISOString();

  await sheets.spreadsheets.values.update({
    spreadsheetId,
    range: "meta!A2:B2",
    valueInputOption: "RAW",
    requestBody: {
      values: [[nextRev, nowIso]],
    },
  });

  return nextRev;
}
