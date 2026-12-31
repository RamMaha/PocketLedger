import { clearAuthState, getBearerToken } from "../auth/storage";

const BASE_URL = (process.env.EXPO_PUBLIC_API_BASE_URL ?? "").replace(
  /\/$/,
  "",
);

export type ExpenseItem = {
  id: string;
  userId: string;
  amount: number;
  currency: string;
  category: string;
  merchant?: string;
  note?: string;
  date: string;
  paymentMethod?: string;
  updatedAt?: string;
  receiptFileId?: string;
  receiptName?: string;
};

export type IncomeItem = {
  id: string;
  userId: string;
  date: string;
  amount: number;
  currency: string;
  accountType: "Cash" | "Bank";
  source?: string;
  note?: string;
};

export type OpeningLedger = {
  userId: string;
  openingDate: string;
  cashOpening: number;
  bankOpening: number;
  currency: string;
  updatedAt?: string;
};

export type LedgerPermission = {
  memberEmail: string;
  role: "editor" | "viewer";
  addedAt?: string;
};

export class UnauthorizedError extends Error {
  constructor(message = "Session expired. Please sign in again.") {
    super(message);
    this.name = "UnauthorizedError";
  }
}

async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = await getBearerToken();
  const headers = new Headers(init.headers);

  headers.set("x-client", "mobile");
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  if (!headers.has("Content-Type") && !(init.body instanceof FormData)) {
    headers.set("Content-Type", "application/json");
  }

  const res = await fetch(`${BASE_URL}${path}`, {
    ...init,
    headers,
  });

  if (res.status === 401) {
    await clearAuthState();
    throw new UnauthorizedError();
  }

  const data = (await res.json().catch(() => ({}))) as T & {
    error?: string;
  };

  if (!res.ok) {
    throw new Error(data.error ?? `Request failed (${res.status})`);
  }

  return data;
}

export async function listExpenses(params?: {
  category?: string;
  month?: string;
}): Promise<{ rev: string; count: number; items: ExpenseItem[] }> {
  const qs = new URLSearchParams();
  if (params?.category && params.category !== "all") {
    qs.set("category", params.category);
  }
  if (params?.month) {
    qs.set("month", params.month);
  }
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  return apiFetch(`/api/expenses${suffix}`, { method: "GET" });
}

export type ReceiptAssetInput = {
  uri: string;
  name: string;
  mimeType: string;
};

export class DriveReconsentError extends Error {
  authUrl?: string;
  constructor(message: string, authUrl?: string) {
    super(message);
    this.name = "DriveReconsentError";
    this.authUrl = authUrl;
  }
}

export async function createExpense(payload: {
  amount: number;
  currency: string;
  category: string;
  date: string;
  merchant?: string;
  paymentMethod?: string;
  note?: string;
  receipt?: ReceiptAssetInput | null;
}): Promise<{ rev: string; item: ExpenseItem }> {
  const token = await getBearerToken();
  const headers = new Headers();
  headers.set("x-client", "mobile");
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  let body: BodyInit;
  if (payload.receipt) {
    const form = new FormData();
    form.append("amount", String(payload.amount));
    form.append("currency", payload.currency);
    form.append("category", payload.category);
    form.append("date", payload.date);
    if (payload.merchant) form.append("merchant", payload.merchant);
    if (payload.paymentMethod)
      form.append("paymentMethod", payload.paymentMethod);
    if (payload.note) form.append("note", payload.note);

    // React Native FormData expects { uri, name, type } rather than a browser File.
    form.append("receipt", {
      uri: payload.receipt.uri,
      name: payload.receipt.name,
      type: payload.receipt.mimeType,
    } as unknown as Blob);

    body = form;
  } else {
    headers.set("Content-Type", "application/json");
    body = JSON.stringify({
      amount: payload.amount,
      currency: payload.currency,
      category: payload.category,
      date: payload.date,
      merchant: payload.merchant,
      paymentMethod: payload.paymentMethod,
      note: payload.note,
    });
  }

  const res = await fetch(`${BASE_URL}/api/expenses`, {
    method: "POST",
    headers,
    body,
  });

  if (res.status === 401) {
    await clearAuthState();
    throw new UnauthorizedError();
  }

  const data = (await res.json().catch(() => ({}))) as {
    rev?: string;
    item?: ExpenseItem;
    error?: string;
    code?: string;
    authUrl?: string;
  };

  if (res.status === 409 && data.code === "DRIVE_RECONSENT_REQUIRED") {
    throw new DriveReconsentError(
      data.error ?? "Connect Google Drive to upload receipts.",
      data.authUrl,
    );
  }

  if (!res.ok || !data.item) {
    throw new Error(data.error ?? `Request failed (${res.status})`);
  }

  return { rev: data.rev ?? "0", item: data.item };
}

export async function deleteExpense(
  id: string,
): Promise<{ rev: string; deletedId: string }> {
  return apiFetch(`/api/expenses/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export async function updateExpense(
  id: string,
  payload: {
    amount?: number;
    currency?: string;
    category?: string;
    merchant?: string;
    note?: string;
    date?: string;
    paymentMethod?: string;
    removeReceipt?: boolean;
    receipt?: ReceiptAssetInput | null;
  },
): Promise<{ rev: string; item: ExpenseItem }> {
  const token = await getBearerToken();
  const headers = new Headers();
  headers.set("x-client", "mobile");
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  let body: BodyInit;
  if (payload.receipt) {
    const form = new FormData();
    if (payload.amount !== undefined)
      form.append("amount", String(payload.amount));
    if (payload.currency !== undefined)
      form.append("currency", payload.currency);
    if (payload.category !== undefined)
      form.append("category", payload.category);
    if (payload.merchant !== undefined)
      form.append("merchant", payload.merchant);
    if (payload.note !== undefined) form.append("note", payload.note);
    if (payload.date !== undefined) form.append("date", payload.date);
    if (payload.paymentMethod !== undefined) {
      form.append("paymentMethod", payload.paymentMethod);
    }
    if (payload.removeReceipt) form.append("removeReceipt", "true");

    form.append("receipt", {
      uri: payload.receipt.uri,
      name: payload.receipt.name,
      type: payload.receipt.mimeType,
    } as unknown as Blob);

    body = form;
  } else {
    headers.set("Content-Type", "application/json");
    body = JSON.stringify({
      amount: payload.amount,
      currency: payload.currency,
      category: payload.category,
      merchant: payload.merchant,
      note: payload.note,
      date: payload.date,
      paymentMethod: payload.paymentMethod,
      removeReceipt: payload.removeReceipt,
    });
  }

  const res = await fetch(
    `${BASE_URL}/api/expenses/${encodeURIComponent(id)}`,
    {
      method: "PATCH",
      headers,
      body,
    },
  );

  if (res.status === 401) {
    await clearAuthState();
    throw new UnauthorizedError();
  }

  const data = (await res.json().catch(() => ({}))) as {
    rev?: string;
    item?: ExpenseItem;
    error?: string;
    code?: string;
    authUrl?: string;
  };

  if (res.status === 409 && data.code === "DRIVE_RECONSENT_REQUIRED") {
    throw new DriveReconsentError(
      data.error ?? "Connect Google Drive to upload receipts.",
      data.authUrl,
    );
  }

  if (!res.ok || !data.item) {
    throw new Error(data.error ?? `Request failed (${res.status})`);
  }

  return { rev: data.rev ?? "0", item: data.item };
}

export async function listIncome(
  month?: string,
): Promise<{ count: number; items: IncomeItem[] }> {
  const suffix = month ? `?month=${encodeURIComponent(month)}` : "";
  return apiFetch(`/api/income${suffix}`, { method: "GET" });
}

export async function createIncome(payload: {
  date: string;
  amount: number;
  currency: string;
  accountType: "Cash" | "Bank";
  source?: string;
  note?: string;
}): Promise<{ rev: string; item: IncomeItem }> {
  return apiFetch("/api/income", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function deleteIncome(
  id: string,
): Promise<{ rev: string; deletedId: string }> {
  return apiFetch(`/api/income/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export async function getOpeningLedger(): Promise<{
  opening: OpeningLedger | null;
}> {
  return apiFetch("/api/ledger/opening", { method: "GET" });
}

export async function listPermissions(): Promise<{
  permissions: LedgerPermission[];
}> {
  return apiFetch("/api/permissions", { method: "GET" });
}

export async function upsertPermission(payload: {
  memberEmail: string;
  role: "editor" | "viewer";
}): Promise<{ permissions: LedgerPermission[] }> {
  return apiFetch("/api/permissions", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function removePermission(
  memberEmail: string,
): Promise<{ permissions: LedgerPermission[] }> {
  return apiFetch(`/api/permissions?email=${encodeURIComponent(memberEmail)}`, {
    method: "DELETE",
  });
}
