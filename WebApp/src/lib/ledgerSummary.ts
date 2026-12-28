export type OpeningLedger = {
  userId: string;
  openingDate: string; // YYYY-MM-DD
  cashOpening: number;
  bankOpening: number;
  currency: string;
  updatedAt?: string;
};

export type IncomeEntry = {
  id: string;
  userId: string;
  date: string; // YYYY-MM-DD
  amount: number;
  currency: string;
  accountType: "Cash" | "Bank";
  source?: string;
  note?: string;
};

export type ExpenseLike = {
  amount: number;
  currency?: string;
  date?: string;
  paymentMethod?: string;
  deletedAt?: string;
};

const BANK_METHODS = new Set([
  "card",
  "account transfer",
  "upi",
  "apple pay / wallet",
  "apple pay",
  "bank transfer",
]);

export function normalizePaymentMethod(raw?: string): string {
  const v = (raw ?? "Account Transfer").trim().toLowerCase();
  if (v === "cash") return "Cash";
  if (v === "card") return "Card";
  if (v === "upi") return "UPI";
  if (v === "apple pay" || v === "apple pay / wallet")
    return "Apple Pay / Wallet";
  if (v === "account transfer" || v === "bank transfer")
    return "Account Transfer";
  return raw?.trim() || "Account Transfer";
}

export function computeLedgerSummary(params: {
  opening: OpeningLedger | null;
  incomes: IncomeEntry[];
  expenses: ExpenseLike[];
  selectedMonth: string; // "YYYY-MM" or "all"
}) {
  const { opening, incomes, expenses, selectedMonth } = params;
  const openingDate = opening?.openingDate || "";

  const activeExpenses = expenses.filter((e) => !e.deletedAt);

  // Running balances from openingDate onward (so monthly filter still shows true "Now" balances)
  const runningExpenses = openingDate
    ? activeExpenses.filter((e) => !e.date || e.date >= openingDate)
    : activeExpenses;
  const runningIncomes = openingDate
    ? incomes.filter((i) => !i.date || i.date >= openingDate)
    : incomes;

  const byMethod: Record<string, number> = {
    Cash: 0,
    Card: 0,
    "Account Transfer": 0,
    UPI: 0,
    "Apple Pay / Wallet": 0,
  };

  let cashExpense = 0;
  let bankExpense = 0;
  let totalExpense = 0;

  for (const e of runningExpenses) {
    const amt = Number(e.amount) || 0;
    const method = normalizePaymentMethod(e.paymentMethod);
    byMethod[method] = (byMethod[method] ?? 0) + amt;
    totalExpense += amt;

    if (method === "Cash") {
      cashExpense += amt;
    } else if (BANK_METHODS.has(method.toLowerCase())) {
      bankExpense += amt;
    }
  }

  // Period-specific totals for the selected month card
  const periodExpenses =
    selectedMonth === "all"
      ? activeExpenses
      : activeExpenses.filter((e) => e.date?.startsWith(selectedMonth));

  const periodByMethod: Record<string, number> = {};
  let periodExpenseTotal = 0;
  for (const e of periodExpenses) {
    const amt = Number(e.amount) || 0;
    const method = normalizePaymentMethod(e.paymentMethod);
    periodByMethod[method] = (periodByMethod[method] ?? 0) + amt;
    periodExpenseTotal += amt;
  }

  const periodIncomes =
    selectedMonth === "all"
      ? incomes
      : incomes.filter((i) => i.date?.startsWith(selectedMonth));

  const monthlyCashIncome = periodIncomes
    .filter((i) => i.accountType === "Cash")
    .reduce((s, i) => s + (Number(i.amount) || 0), 0);

  const monthlyBankIncome = periodIncomes
    .filter((i) => i.accountType === "Bank")
    .reduce((s, i) => s + (Number(i.amount) || 0), 0);

  const totalCashIncome = runningIncomes
    .filter((i) => i.accountType === "Cash")
    .reduce((s, i) => s + (Number(i.amount) || 0), 0);

  const totalBankIncome = runningIncomes
    .filter((i) => i.accountType === "Bank")
    .reduce((s, i) => s + (Number(i.amount) || 0), 0);

  const cashOpening = Number(opening?.cashOpening) || 0;
  const bankOpening = Number(opening?.bankOpening) || 0;

  const cashInHandNow = cashOpening + totalCashIncome - cashExpense;
  const cashInAccountNow = bankOpening + totalBankIncome - bankExpense;

  return {
    openingDate: openingDate || "—",
    cashOpening,
    bankOpening,
    cashExpense,
    bankExpense,
    totalExpense,
    cashInHandNow,
    cashInAccountNow,
    monthlyCashIncome,
    monthlyBankIncome,
    monthlyIncomeTotal: monthlyCashIncome + monthlyBankIncome,
    periodExpenseTotal,
    byMethod,
    periodByMethod,
  };
}
