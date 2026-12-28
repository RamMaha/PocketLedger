export type Expense = {
  id: string;
  title?: string;
  description?: string;
  merchant?: string;
  paymentMethod?: string;
  note?: string;
  category?: string;
  currency?: string;
  amount: number;
  date?: string; // YYYY-MM-DD
  updatedAt?: string;
  createdAt?: string;
  deletedAt?: string;
};

export type IncomeEntry = {
  id: string;
  userId?: string;
  date: string; // YYYY-MM-DD
  amount: number;
  currency?: string;
  accountType: "Cash" | "Bank";
  source?: string;
  note?: string;
  updatedAt?: string;
  createdAt?: string;
};

export const STANDARD_PAYMENT_METHODS = [
  "Cash",
  "Card",
  "Account Transfer",
  "UPI",
  "Apple Pay / Wallet",
];

export const DEFAULT_CATEGORIES = [
  "Rent Expenses",
  "Food Expenses",
  "Bank Charges",
  "Mobile Recharge",
  "Transport",
  "Utilities",
  "Shopping",
  "Healthcare",
];

export function formatIsoDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function getTodayIsoDate(now: Date = new Date()): string {
  return formatIsoDate(now);
}

export function normalizePaymentMethod(raw?: string): string {
  const v = (raw ?? "Account Transfer").trim().toLowerCase();
  if (v === "cash") return "Cash";
  if (v === "card") return "Card";
  if (v === "upi") return "UPI";
  if (v === "apple pay" || v === "apple pay / wallet") {
    return "Apple Pay / Wallet";
  }
  if (v === "account transfer" || v === "bank transfer") {
    return "Account Transfer";
  }
  return raw?.trim() || "Account Transfer";
}
