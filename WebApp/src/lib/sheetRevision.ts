import type { sheets_v4 } from "googleapis";
import { getRedis } from "@/lib/redis";

export type SheetsClient = sheets_v4.Sheets;

export async function bumpSheetRevisionAndInvalidateCache(params: {
  spreadsheetId: string;
  userId: string;
  sheets: SheetsClient;
}): Promise<string> {
  const { spreadsheetId, userId, sheets } = params;
  const redis = getRedis();

  const currentRevKey = `sheets:meta:rev:${spreadsheetId}`;
  const cachedRev = await redis.get(currentRevKey);

  const metaRes = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: "meta!A2:B2",
  });

  const currentRevNum =
    Number(metaRes.data.values?.[0]?.[0] ?? cachedRev ?? "0") || 0;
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

  const keysToDelete = [
    currentRevKey,
    `sheets:expenses:${spreadsheetId}:${userId}:rev:${currentRevNum}`,
  ];
  if (cachedRev && cachedRev !== String(currentRevNum)) {
    keysToDelete.push(
      `sheets:expenses:${spreadsheetId}:${userId}:rev:${cachedRev}`,
    );
  }

  await redis.del(...keysToDelete);

  return nextRev;
}
