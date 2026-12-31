import { createServiceAccountSheetsClient } from "@/lib/sheetsExpenses";

export type LedgerRole = "owner" | "editor" | "viewer";

export type PermissionEntry = {
  ownerUserId: string;
  memberEmail: string;
  role: "editor" | "viewer";
  addedBy: string;
  createdAt: string;
  updatedAt: string;
};

const SHEET_NAME = "permissions";
const RANGE = `${SHEET_NAME}!A2:F`;

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export async function listAllPermissions(): Promise<PermissionEntry[]> {
  const spreadsheetId = process.env.GOOGLE_SHEET_ID;
  if (!spreadsheetId) throw new Error("GOOGLE_SHEET_ID is missing");

  const sheets = createServiceAccountSheetsClient();
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: RANGE,
  });

  const rows = (res.data.values ?? []) as string[][];
  return rows
    .filter((r) => r.length >= 3 && r[0] && r[1])
    .map((r) => ({
      ownerUserId: r[0].trim(),
      memberEmail: normalizeEmail(r[1]),
      role: r[2]?.trim().toLowerCase() === "editor" ? "editor" : "viewer",
      addedBy: r[3]?.trim() ?? "",
      createdAt: r[4]?.trim() ?? "",
      updatedAt: r[5]?.trim() ?? "",
    }));
}

export async function listMembersForOwner(
  ownerUserId: string,
): Promise<PermissionEntry[]> {
  const all = await listAllPermissions();
  return all.filter((p) => p.ownerUserId === ownerUserId);
}

export async function resolveLedgerAccess(user: {
  userId: string;
  email?: string | null;
}): Promise<{
  role: LedgerRole;
  ledgerUserId: string;
  canEdit: boolean;
  canManageMembers: boolean;
}> {
  const email = normalizeEmail(user.email ?? "");
  if (!email) {
    return {
      role: "owner",
      ledgerUserId: user.userId,
      canEdit: true,
      canManageMembers: true,
    };
  }

  const all = await listAllPermissions();
  const match = all.find((p) => p.memberEmail === email);

  if (match) {
    return {
      role: match.role,
      ledgerUserId: match.ownerUserId,
      canEdit: match.role === "editor",
      canManageMembers: false,
    };
  }

  return {
    role: "owner",
    ledgerUserId: user.userId,
    canEdit: true,
    canManageMembers: true,
  };
}

export async function upsertPermission(input: {
  ownerUserId: string;
  memberEmail: string;
  role: "editor" | "viewer";
  addedBy: string;
}): Promise<PermissionEntry> {
  const spreadsheetId = process.env.GOOGLE_SHEET_ID;
  if (!spreadsheetId) throw new Error("GOOGLE_SHEET_ID is missing");

  const sheets = createServiceAccountSheetsClient();
  const normalizedEmail = normalizeEmail(input.memberEmail);
  const now = new Date().toISOString();

  const res = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: RANGE,
  });
  const rows = (res.data.values ?? []) as string[][];

  const existingIndex = rows.findIndex(
    (r) =>
      r[0]?.trim() === input.ownerUserId &&
      normalizeEmail(r[1] ?? "") === normalizedEmail,
  );

  if (existingIndex >= 0) {
    const rowNumber = existingIndex + 2;
    const createdAt = rows[existingIndex]?.[4]?.trim() || now;
    const updated: PermissionEntry = {
      ownerUserId: input.ownerUserId,
      memberEmail: normalizedEmail,
      role: input.role,
      addedBy: input.addedBy,
      createdAt,
      updatedAt: now,
    };
    await sheets.spreadsheets.values.update({
      spreadsheetId,
      range: `${SHEET_NAME}!A${rowNumber}:F${rowNumber}`,
      valueInputOption: "RAW",
      requestBody: {
        values: [
          [
            updated.ownerUserId,
            updated.memberEmail,
            updated.role,
            updated.addedBy,
            updated.createdAt,
            updated.updatedAt,
          ],
        ],
      },
    });
    return updated;
  }

  const created: PermissionEntry = {
    ownerUserId: input.ownerUserId,
    memberEmail: normalizedEmail,
    role: input.role,
    addedBy: input.addedBy,
    createdAt: now,
    updatedAt: now,
  };
  await sheets.spreadsheets.values.append({
    spreadsheetId,
    range: `${SHEET_NAME}!A:F`,
    valueInputOption: "RAW",
    requestBody: {
      values: [
        [
          created.ownerUserId,
          created.memberEmail,
          created.role,
          created.addedBy,
          created.createdAt,
          created.updatedAt,
        ],
      ],
    },
  });
  return created;
}

export async function removePermission(
  ownerUserId: string,
  memberEmail: string,
): Promise<boolean> {
  const spreadsheetId = process.env.GOOGLE_SHEET_ID;
  if (!spreadsheetId) throw new Error("GOOGLE_SHEET_ID is missing");

  const sheets = createServiceAccountSheetsClient();
  const normalizedEmail = normalizeEmail(memberEmail);

  const meta = await sheets.spreadsheets.get({
    spreadsheetId,
    fields: "sheets(properties(sheetId,title))",
  });
  const sheetId = meta.data.sheets?.find(
    (s) => s.properties?.title === SHEET_NAME,
  )?.properties?.sheetId;
  if (sheetId === undefined)
    throw new Error(`Sheet tab "${SHEET_NAME}" not found`);

  const res = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: RANGE,
  });
  const rows = (res.data.values ?? []) as string[][];

  const existingIndex = rows.findIndex(
    (r) =>
      r[0]?.trim() === ownerUserId &&
      normalizeEmail(r[1] ?? "") === normalizedEmail,
  );
  if (existingIndex < 0) return false;

  const startIndex = existingIndex + 1; // 0-based row index (row 2 = index 1)
  await sheets.spreadsheets.batchUpdate({
    spreadsheetId,
    requestBody: {
      requests: [
        {
          deleteDimension: {
            range: {
              sheetId,
              dimension: "ROWS",
              startIndex,
              endIndex: startIndex + 1,
            },
          },
        },
      ],
    },
  });
  return true;
}
