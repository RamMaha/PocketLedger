import { Readable } from "node:stream";
import { google } from "googleapis";

export const ALLOWED_RECEIPT_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
]);

export const MAX_RECEIPT_BYTES = 10 * 1024 * 1024; // 10 MB

export function createUserDriveClient(accessToken: string) {
  const auth = new google.auth.OAuth2();
  auth.setCredentials({ access_token: accessToken });
  return google.drive({ version: "v3", auth });
}

export async function getOrCreateReceiptsFolder(
  accessToken: string,
): Promise<string> {
  const drive = createUserDriveClient(accessToken);
  const folderName = "ExpenseTrackerReceipts";

  const existing = await drive.files.list({
    q: `name = '${folderName}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`,
    fields: "files(id, name)",
    spaces: "drive",
  });

  const foundId = existing.data.files?.[0]?.id;
  if (foundId) return foundId;

  const created = await drive.files.create({
    requestBody: {
      name: folderName,
      mimeType: "application/vnd.google-apps.folder",
    },
    fields: "id",
  });

  if (!created.data.id) {
    throw new Error("Failed to create receipts folder in Google Drive");
  }
  return created.data.id;
}

export async function uploadReceiptToUserDrive(params: {
  accessToken: string;
  buffer: Buffer;
  fileName: string;
  mimeType: string;
  expenseId: string;
  userId: string;
}): Promise<{ fileId: string; name: string; mimeType: string }> {
  const drive = createUserDriveClient(params.accessToken);
  const folderId =
    process.env.GOOGLE_DRIVE_RECEIPTS_FOLDER_ID ||
    (await getOrCreateReceiptsFolder(params.accessToken));

  const res = await drive.files.create({
    requestBody: {
      name: `${params.expenseId}-${params.fileName}`,
      mimeType: params.mimeType,
      parents: [folderId],
      appProperties: {
        expenseId: params.expenseId,
        userId: params.userId,
      },
    },
    media: {
      mimeType: params.mimeType,
      body: Readable.from(params.buffer),
    },
    fields: "id, name, mimeType",
  });

  if (!res.data.id) {
    throw new Error("Google Drive did not return a file ID");
  }

  return {
    fileId: res.data.id,
    name: res.data.name ?? params.fileName,
    mimeType: res.data.mimeType ?? params.mimeType,
  };
}

export async function getUserReceiptStream(
  accessToken: string,
  fileId: string,
) {
  const drive = createUserDriveClient(accessToken);

  const meta = await drive.files.get({
    fileId,
    fields: "id, name, mimeType, appProperties",
  });

  const media = await drive.files.get(
    { fileId, alt: "media" },
    { responseType: "stream" },
  );

  return {
    meta: meta.data,
    stream: media.data as Readable,
  };
}
