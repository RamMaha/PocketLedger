"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { clearExpensesEtagCache } from "@/lib/expensesClient";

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
  date?: string;
  updatedAt?: string;
  createdAt?: string;
  deletedAt?: string;
};

type ExpensesResponse =
  | Expense[]
  | {
      items?: Expense[];
      expenses?: Expense[];
    };

export type OpeningLedger = {
  userId?: string;
  openingDate: string; // YYYY-MM-DD
  cashOpening: number;
  bankOpening: number;
  currency?: string;
  updatedAt?: string;
};

type OpeningResponse =
  | OpeningLedger
  | null
  | {
      opening?: OpeningLedger | null;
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
};

type IncomeResponse =
  | IncomeEntry[]
  | {
      items?: IncomeEntry[];
      incomes?: IncomeEntry[];
    };

const CATEGORY_COLORS = [
  "#c85a82",
  "#3f8f8b",
  "#0f9d8a",
  "#4b918d",
  "#5b7c99",
  "#d98a3c",
];

const STANDARD_PAYMENT_METHODS = [
  "Cash",
  "Card",
  "Account Transfer",
  "UPI",
  "Apple Pay / Wallet",
];

const BANK_METHODS = new Set([
  "card",
  "account transfer",
  "bank transfer",
  "upi",
  "apple pay",
  "apple pay / wallet",
]);

const ACTION_BUTTON_CLASS =
  "inline-flex items-center justify-center rounded-full border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 shadow-xs transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50";

function normalizePaymentMethod(raw?: string): string {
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

function getCurrentMonthKey(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
}

function shiftMonthKey(monthKey: string, deltaMonths: number): string {
  const match = /^(\d{4})-(\d{2})$/.exec(monthKey);
  if (!match) return getCurrentMonthKey();

  const year = Number(match[1]);
  const monthIndex = Number(match[2]) - 1;
  const shifted = new Date(year, monthIndex + deltaMonths, 1);

  return `${shifted.getFullYear()}-${String(shifted.getMonth() + 1).padStart(2, "0")}`;
}

function formatMonthLabel(monthKey: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(monthKey);
  if (!match) return monthKey;

  const date = new Date(Number(match[1]), Number(match[2]) - 1, 1);
  return date.toLocaleDateString(undefined, {
    month: "short",
    year: "numeric",
  });
}

function formatShortDay(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) return isoDate;
  const d = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function formatDetailDateHeading(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) return isoDate;
  const d = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return d
    .toLocaleDateString(undefined, {
      weekday: "short",
      month: "short",
      day: "numeric",
      year: "numeric",
    })
    .toUpperCase();
}

function toIsoDateKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function extractMonthKeyFromDate(dateStr?: string): string | null {
  if (!dateStr) return null;
  const match = /^(\d{4}-\d{2})/.exec(dateStr.trim());
  return match ? match[1] : null;
}

function listMonthKeysBetween(startMonth: string, endMonth: string): string[] {
  if (!/^\d{4}-\d{2}$/.test(startMonth) || !/^\d{4}-\d{2}$/.test(endMonth)) {
    return [];
  }
  if (startMonth > endMonth) return [];

  const keys: string[] = [];
  let cursor = startMonth;
  while (cursor <= endMonth) {
    keys.push(cursor);
    cursor = shiftMonthKey(cursor, 1);
  }
  return keys;
}

function extractExpenseMonthKey(expense: Expense): string | null {
  const raw = expense.date || expense.createdAt || expense.updatedAt || "";
  return extractMonthKeyFromDate(raw);
}

function normalizeExpenses(payload: ExpensesResponse): Expense[] {
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload.items)) return payload.items;
  return Array.isArray(payload.expenses) ? payload.expenses : [];
}

function normalizeOpening(payload: OpeningResponse): OpeningLedger | null {
  if (!payload) return null;
  if ("opening" in payload) {
    return payload.opening ?? null;
  }
  if ("openingDate" in payload) {
    return payload;
  }
  return null;
}

function normalizeIncomes(payload: IncomeResponse): IncomeEntry[] {
  if (Array.isArray(payload)) return payload;
  if ("items" in payload && Array.isArray(payload.items)) return payload.items;
  if ("incomes" in payload && Array.isArray(payload.incomes)) {
    return payload.incomes;
  }
  return [];
}

function sortMostRecentFirst(items: Expense[]): Expense[] {
  return [...items].sort((a, b) => {
    const aKey = a.updatedAt || a.date || a.createdAt || "";
    const bKey = b.updatedAt || b.date || b.createdAt || "";

    if (a.date && b.date && a.date !== b.date) {
      return a.date < b.date ? 1 : -1;
    }
    if (aKey !== bKey) {
      return aKey < bKey ? 1 : -1;
    }
    return b.id.localeCompare(a.id);
  });
}

export type DashboardProps = {
  userEmail?: string;
  userName?: string;
  expensesHref?: string;
};

export function Dashboard({
  userEmail,
  userName,
  expensesHref = "/expenses",
}: DashboardProps) {
  void userEmail;
  void userName;

  const currentMonthKey = useMemo(() => getCurrentMonthKey(), []);
  const previousMonthKey = useMemo(
    () => shiftMonthKey(currentMonthKey, -1),
    [currentMonthKey],
  );
  const nextMonthKey = useMemo(
    () => shiftMonthKey(currentMonthKey, 1),
    [currentMonthKey],
  );

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [opening, setOpening] = useState<OpeningLedger | null>(null);
  const [incomes, setIncomes] = useState<IncomeEntry[]>([]);

  const [selectedMonth, setSelectedMonth] = useState<string>(currentMonthKey);
  const [selectedCategory, setSelectedCategory] = useState<string>("all");
  const [selectedMethod, setSelectedMethod] = useState<string>("all");
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [weekOffset, setWeekOffset] = useState<number>(0);

  // Opening Ledger Modal state (view-first once saved; explicit unlock to edit)
  const [openingModalOpen, setOpeningModalOpen] = useState(false);
  const [isEditingOpening, setIsEditingOpening] = useState(false);
  const [openingDateInput, setOpeningDateInput] = useState("2026-12-20");
  const [cashOpeningInput, setCashOpeningInput] = useState("0");
  const [bankOpeningInput, setBankOpeningInput] = useState("0");
  const [openingCurrencyInput, setOpeningCurrencyInput] = useState("AED");
  const [savingOpening, setSavingOpening] = useState(false);
  const [openingError, setOpeningError] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);

  const fetchAllLedgerData = useCallback(
    async (signal: AbortSignal, bypassCache = false) => {
      const fetchOpts: RequestInit = {
        signal,
        cache: bypassCache ? "no-store" : "default",
        credentials: "include",
      };

      const [expRes, openRes, incRes] = await Promise.all([
        fetch("/api/expenses", fetchOpts),
        fetch("/api/ledger/opening", {
          signal,
          cache: "no-store",
          credentials: "include",
        }),
        fetch("/api/income", {
          signal,
          cache: "no-store",
          credentials: "include",
        }),
      ]);

      if (!expRes.ok) {
        const body = (await expRes.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(body.error ?? "Failed to sync expenses");
      }

      const expPayload = (await expRes.json()) as ExpensesResponse;
      const openPayload = openRes.ok
        ? ((await openRes.json().catch(() => null)) as OpeningResponse)
        : null;
      const incPayload = incRes.ok
        ? ((await incRes.json().catch(() => [])) as IncomeResponse)
        : [];

      return {
        expenses: sortMostRecentFirst(normalizeExpenses(expPayload)),
        opening: normalizeOpening(openPayload),
        incomes: normalizeIncomes(incPayload),
      };
    },
    [],
  );

  useEffect(() => {
    const controller = new AbortController();
    abortRef.current = controller;

    fetchAllLedgerData(controller.signal)
      .then((data) => {
        setExpenses(data.expenses);
        setOpening(data.opening);
        setIncomes(data.incomes);
        setError(null);
      })
      .catch((err: unknown) => {
        if (err instanceof Error && err.name === "AbortError") return;
        setError(
          err instanceof Error ? err.message : "Failed to sync dashboard",
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      });

    return () => controller.abort();
  }, [fetchAllLedgerData]);

  const handleRefresh = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    clearExpensesEtagCache();
    setLoading(true);
    setError(null);

    try {
      const data = await fetchAllLedgerData(controller.signal, true);
      setExpenses(data.expenses);
      setOpening(data.opening);
      setIncomes(data.incomes);
    } catch (err: unknown) {
      if (err instanceof Error && err.name === "AbortError") return;
      setError(err instanceof Error ? err.message : "Failed to sync dashboard");
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    }
  }, [fetchAllLedgerData]);

  const openOpeningModal = useCallback(() => {
    setOpeningError(null);
    setOpeningDateInput(opening?.openingDate || "2026-12-20");
    setCashOpeningInput(String(opening?.cashOpening ?? 0));
    setBankOpeningInput(String(opening?.bankOpening ?? 0));
    setOpeningCurrencyInput((opening?.currency || "AED").toUpperCase());
    setIsEditingOpening(!opening);
    setOpeningModalOpen(true);
  }, [opening]);

  const handleCancelOpeningEdit = useCallback(() => {
    setOpeningError(null);
    if (opening) {
      setOpeningDateInput(opening.openingDate);
      setCashOpeningInput(String(opening.cashOpening ?? 0));
      setBankOpeningInput(String(opening.bankOpening ?? 0));
      setOpeningCurrencyInput((opening.currency || "AED").toUpperCase());
      setIsEditingOpening(false);
    } else {
      setOpeningModalOpen(false);
    }
  }, [opening]);

  const handleSaveOpening = async (e: React.FormEvent) => {
    e.preventDefault();
    setOpeningError(null);

    const cashVal = Number(cashOpeningInput);
    const bankVal = Number(bankOpeningInput);
    const trimmedDate = openingDateInput.trim();

    if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmedDate)) {
      setOpeningError("Opening date must be YYYY-MM-DD.");
      return;
    }
    if (!Number.isFinite(cashVal) || cashVal < 0) {
      setOpeningError("Cash opening balance must be 0 or greater.");
      return;
    }
    if (!Number.isFinite(bankVal) || bankVal < 0) {
      setOpeningError("Bank opening balance must be 0 or greater.");
      return;
    }

    setSavingOpening(true);
    try {
      const res = await fetch("/api/ledger/opening", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          openingDate: trimmedDate,
          cashOpening: cashVal,
          bankOpening: bankVal,
          currency: openingCurrencyInput.trim().toUpperCase() || "AED",
        }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        error?: string;
        opening?: OpeningLedger;
      };
      if (res.status === 409) {
        throw new Error(
          body.error ??
            `An opening ledger entry already exists for ${trimmedDate}.`,
        );
      }
      if (!res.ok) {
        throw new Error(body.error ?? "Failed to save opening balance");
      }
      if (body.opening) {
        setOpening(body.opening);
      }
      setIsEditingOpening(false);
      setOpeningModalOpen(false);
      await handleRefresh();
    } catch (err) {
      setOpeningError(
        err instanceof Error ? err.message : "Failed to save opening balance",
      );
    } finally {
      setSavingOpening(false);
    }
  };

  const monthExpenses = useMemo(() => {
    const active = expenses.filter((e) => !e.deletedAt);
    if (selectedMonth === "all") return active;
    return active.filter(
      (item) => extractExpenseMonthKey(item) === selectedMonth,
    );
  }, [expenses, selectedMonth]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const item of monthExpenses) {
      if (item.category) set.add(item.category);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [monthExpenses]);

  const paymentMethods = useMemo(() => {
    const set = new Set<string>(STANDARD_PAYMENT_METHODS);
    for (const item of monthExpenses) {
      set.add(normalizePaymentMethod(item.paymentMethod));
    }
    return Array.from(set);
  }, [monthExpenses]);

  const filteredExpenses = useMemo(() => {
    return monthExpenses.filter((item) => {
      if (selectedCategory !== "all" && item.category !== selectedCategory) {
        return false;
      }
      if (selectedMethod !== "all") {
        const normalized = normalizePaymentMethod(item.paymentMethod);
        if (selectedMethod === "Bank") {
          if (!BANK_METHODS.has(normalized.toLowerCase())) return false;
        } else if (normalized !== selectedMethod) {
          return false;
        }
      }
      if (selectedDate && item.date !== selectedDate) {
        return false;
      }
      return true;
    });
  }, [monthExpenses, selectedCategory, selectedMethod, selectedDate]);

  const primaryCurrency = useMemo(
    () =>
      opening?.currency ||
      filteredExpenses[0]?.currency ||
      monthExpenses[0]?.currency ||
      "AED",
    [opening?.currency, filteredExpenses, monthExpenses],
  );

  const ledgerSummary = useMemo(() => {
    const activeExpenses = expenses.filter((e) => !e.deletedAt);
    const openingDate = opening?.openingDate || "";
    const baseOpeningMonth = extractMonthKeyFromDate(openingDate);
    const baseCashOpening = Number(opening?.cashOpening) || 0;
    const baseBankOpening = Number(opening?.bankOpening) || 0;
    const isAllMonths = selectedMonth === "all";

    const monthlyCashIncomeMap = new Map<string, number>();
    const monthlyBankIncomeMap = new Map<string, number>();
    for (const inc of incomes) {
      const mk = extractMonthKeyFromDate(inc.date);
      if (!mk) continue;
      const amt = Number(inc.amount) || 0;
      if (inc.accountType === "Cash") {
        monthlyCashIncomeMap.set(mk, (monthlyCashIncomeMap.get(mk) ?? 0) + amt);
      } else {
        monthlyBankIncomeMap.set(mk, (monthlyBankIncomeMap.get(mk) ?? 0) + amt);
      }
    }

    const monthlyCashExpenseMap = new Map<string, number>();
    const monthlyBankExpenseMap = new Map<string, number>();

    let periodCashExpense = 0;
    let periodBankExpense = 0;

    for (const item of activeExpenses) {
      const amt = Number(item.amount) || 0;
      const method = normalizePaymentMethod(item.paymentMethod);
      const mk = extractExpenseMonthKey(item);
      const isBank = BANK_METHODS.has(method.toLowerCase());

      if (mk) {
        if (method === "Cash") {
          monthlyCashExpenseMap.set(
            mk,
            (monthlyCashExpenseMap.get(mk) ?? 0) + amt,
          );
        } else if (isBank) {
          monthlyBankExpenseMap.set(
            mk,
            (monthlyBankExpenseMap.get(mk) ?? 0) + amt,
          );
        }
      }

      const inSelectedPeriod = isAllMonths || mk === selectedMonth;
      if (inSelectedPeriod) {
        if (method === "Cash") {
          periodCashExpense += amt;
        } else if (isBank) {
          periodBankExpense += amt;
        }
      }
    }

    let effectiveCashOpening = baseCashOpening;
    let effectiveBankOpening = baseBankOpening;
    let effectiveOpeningDate = openingDate || "—";
    let isCarriedForward = false;
    let carriedFromMonth: string | null = null;

    if (!isAllMonths && baseOpeningMonth && selectedMonth > baseOpeningMonth) {
      const monthsToRoll = listMonthKeysBetween(
        baseOpeningMonth,
        shiftMonthKey(selectedMonth, -1),
      );

      let runningCash = baseCashOpening;
      let runningBank = baseBankOpening;

      for (const mk of monthsToRoll) {
        runningCash =
          runningCash +
          (monthlyCashIncomeMap.get(mk) ?? 0) -
          (monthlyCashExpenseMap.get(mk) ?? 0);
        runningBank =
          runningBank +
          (monthlyBankIncomeMap.get(mk) ?? 0) -
          (monthlyBankExpenseMap.get(mk) ?? 0);
      }

      effectiveCashOpening = runningCash;
      effectiveBankOpening = runningBank;
      effectiveOpeningDate = `${selectedMonth}-01`;
      isCarriedForward = true;
      carriedFromMonth = shiftMonthKey(selectedMonth, -1);
    }

    const periodIncomes = isAllMonths
      ? incomes
      : incomes.filter(
          (i) => extractMonthKeyFromDate(i.date) === selectedMonth,
        );

    const monthlyCashIncome = periodIncomes
      .filter((i) => i.accountType === "Cash")
      .reduce((s, i) => s + (Number(i.amount) || 0), 0);
    const monthlyBankIncome = periodIncomes
      .filter((i) => i.accountType === "Bank")
      .reduce((s, i) => s + (Number(i.amount) || 0), 0);

    const totalExpense = periodCashExpense + periodBankExpense;
    const cashInHandNow =
      effectiveCashOpening + monthlyCashIncome - periodCashExpense;
    const cashInAccountNow =
      effectiveBankOpening + monthlyBankIncome - periodBankExpense;

    return {
      isAllMonths,
      baseOpeningDate: openingDate || "—",
      openingDate: effectiveOpeningDate,
      isCarriedForward,
      carriedFromMonth,
      cashOpening: effectiveCashOpening,
      bankOpening: effectiveBankOpening,
      periodCashExpense,
      periodBankExpense,
      totalExpense,
      monthlyCashIncome,
      monthlyBankIncome,
      monthlyIncomeTotal: monthlyCashIncome + monthlyBankIncome,
      cashInHandNow,
      cashInAccountNow,
    };
  }, [expenses, incomes, opening, selectedMonth]);

  const colorByCategory = useMemo(() => {
    const map = new Map<string, string>();
    const allSortedCats = Array.from(
      new Set(monthExpenses.map((e) => e.category || "Uncategorized")),
    ).sort((a, b) => a.localeCompare(b));
    allSortedCats.forEach((cat, idx) => {
      map.set(cat, CATEGORY_COLORS[idx % CATEGORY_COLORS.length]);
    });
    return map;
  }, [monthExpenses]);

  const categoryBreakdown = useMemo(() => {
    const totals = new Map<string, number>();
    let sumAll = 0;

    for (const item of monthExpenses) {
      if (selectedCategory !== "all" && item.category !== selectedCategory) {
        continue;
      }
      if (selectedMethod !== "all") {
        const normalized = normalizePaymentMethod(item.paymentMethod);
        if (selectedMethod === "Bank") {
          if (!BANK_METHODS.has(normalized.toLowerCase())) continue;
        } else if (normalized !== selectedMethod) {
          continue;
        }
      }
      if (selectedDate && item.date !== selectedDate) {
        continue;
      }
      const amt = Number(item.amount) || 0;
      const cat = item.category || "Uncategorized";
      totals.set(cat, (totals.get(cat) ?? 0) + amt);
      sumAll += amt;
    }

    return Array.from(totals.entries())
      .map(([name, amount]) => ({
        name,
        amount,
        pct: sumAll > 0 ? Math.round((amount / sumAll) * 100) : 0,
        color: colorByCategory.get(name) ?? CATEGORY_COLORS[0],
      }))
      .sort((a, b) => b.amount - a.amount);
  }, [
    monthExpenses,
    selectedCategory,
    selectedMethod,
    selectedDate,
    colorByCategory,
  ]);

  const isAdjacentMonth =
    selectedMonth === previousMonthKey || selectedMonth === nextMonthKey;

  const dailyRhythm = useMemo(() => {
    const days: { dateKey: string; label: string; total: number }[] = [];

    if (isAdjacentMonth) {
      const match = /^(\d{4})-(\d{2})$/.exec(selectedMonth);
      const year = match ? Number(match[1]) : new Date().getFullYear();
      const monthIndex = match ? Number(match[2]) - 1 : new Date().getMonth();
      const baseStart = new Date(year, monthIndex, 1 + weekOffset * 7);
      baseStart.setHours(0, 0, 0, 0);

      for (let i = 0; i < 7; i += 1) {
        const d = new Date(baseStart);
        d.setDate(baseStart.getDate() + i);
        const key = toIsoDateKey(d);
        const dayTotal = expenses
          .filter((item) => {
            if (item.deletedAt) return false;
            if (item.date !== key) return false;
            if (
              selectedCategory !== "all" &&
              item.category !== selectedCategory
            ) {
              return false;
            }
            if (selectedMethod !== "all") {
              const normalized = normalizePaymentMethod(item.paymentMethod);
              if (selectedMethod === "Bank") {
                if (!BANK_METHODS.has(normalized.toLowerCase())) return false;
              } else if (normalized !== selectedMethod) {
                return false;
              }
            }
            return true;
          })
          .reduce((s, item) => s + (Number(item.amount) || 0), 0);

        days.push({
          dateKey: key,
          label: formatShortDay(key),
          total: dayTotal,
        });
      }
    } else {
      const anchorDate = new Date();
      anchorDate.setHours(0, 0, 0, 0);
      anchorDate.setDate(anchorDate.getDate() + weekOffset * 7);

      for (let offset = 6; offset >= 0; offset -= 1) {
        const d = new Date(anchorDate);
        d.setDate(anchorDate.getDate() - offset);
        const key = toIsoDateKey(d);
        const dayTotal = expenses
          .filter((item) => {
            if (item.deletedAt) return false;
            if (item.date !== key) return false;
            if (
              selectedMonth !== "all" &&
              extractExpenseMonthKey(item) !== selectedMonth
            ) {
              return false;
            }
            if (
              selectedCategory !== "all" &&
              item.category !== selectedCategory
            ) {
              return false;
            }
            if (selectedMethod !== "all") {
              const normalized = normalizePaymentMethod(item.paymentMethod);
              if (selectedMethod === "Bank") {
                if (!BANK_METHODS.has(normalized.toLowerCase())) return false;
              } else if (normalized !== selectedMethod) {
                return false;
              }
            }
            return true;
          })
          .reduce((s, item) => s + (Number(item.amount) || 0), 0);

        days.push({
          dateKey: key,
          label: formatShortDay(key),
          total: dayTotal,
        });
      }
    }

    const max = Math.max(1, ...days.map((d) => d.total));
    return {
      rangeLabel: `${days[0]?.label ?? ""} – ${days[days.length - 1]?.label ?? ""}`,
      days: days.map((d) => ({
        ...d,
        fillPct: Math.max(8, Math.round((d.total / max) * 100)),
      })),
    };
  }, [
    expenses,
    selectedMonth,
    isAdjacentMonth,
    selectedCategory,
    selectedMethod,
    weekOffset,
  ]);

  const showSelectionDetails =
    selectedDate !== null || selectedCategory !== "all";

  const selectionTotal = useMemo(
    () =>
      filteredExpenses.reduce(
        (sum, item) => sum + (Number(item.amount) || 0),
        0,
      ),
    [filteredExpenses],
  );

  const selectionHeading = useMemo(() => {
    const parts: string[] = [];
    if (selectedDate) {
      parts.push(formatDetailDateHeading(selectedDate));
    } else if (selectedMonth === "all") {
      parts.push("ALL MONTHS");
    } else {
      parts.push(formatMonthLabel(selectedMonth).toUpperCase());
    }
    if (selectedCategory !== "all") {
      parts.push(selectedCategory);
    }
    if (selectedMethod !== "all") {
      parts.push(selectedMethod);
    }
    return parts.join(" · ");
  }, [selectedDate, selectedMonth, selectedCategory, selectedMethod]);

  const handleSelectMonth = (monthKey: string) => {
    setSelectedMonth(monthKey);
    setSelectedCategory("all");
    setSelectedMethod("all");
    setSelectedDate(null);
    setWeekOffset(0);
  };

  const monthButtons = [
    {
      key: previousMonthKey,
      label: `Prev (${formatMonthLabel(previousMonthKey)})`,
    },
    {
      key: currentMonthKey,
      label: `Current (${formatMonthLabel(currentMonthKey)})`,
    },
    { key: nextMonthKey, label: `Next (${formatMonthLabel(nextMonthKey)})` },
  ];

  const fmtMoney = (n: number) => `${primaryCurrency} ${n.toFixed(2)}`;

  const openingBasisSub = ledgerSummary.isAllMonths
    ? `Base ${ledgerSummary.baseOpeningDate} (cumulative)`
    : ledgerSummary.isCarriedForward && ledgerSummary.carriedFromMonth
      ? `Rolled from ${formatMonthLabel(ledgerSummary.carriedFromMonth)}`
      : `Base ${ledgerSummary.openingDate}`;

  const summaryCards = [
    {
      key: "cash-opening",
      label: "Cash Opening",
      value: fmtMoney(ledgerSummary.cashOpening),
      sub: openingBasisSub,
    },
    {
      key: "bank-opening",
      label: "Bank Opening",
      value: fmtMoney(ledgerSummary.bankOpening),
      sub: openingBasisSub,
    },
    {
      key: "monthly-income",
      label: ledgerSummary.isAllMonths
        ? "Total Income (Cash / Bank)"
        : "Monthly Income (Cash / Bank)",
      value: fmtMoney(ledgerSummary.monthlyIncomeTotal),
      sub: `Cash ${fmtMoney(ledgerSummary.monthlyCashIncome)} · Bank ${fmtMoney(ledgerSummary.monthlyBankIncome)}`,
    },
    {
      key: "total-expense",
      label: "Total Expense",
      value: fmtMoney(ledgerSummary.totalExpense),
      sub: "Sum of all expenses",
    },
    {
      key: "cash-expense",
      label: "Cash",
      value: fmtMoney(ledgerSummary.periodCashExpense),
      sub: "Sum of all cash expenses",
    },
    {
      key: "bank-expense",
      label: "Bank Methods (Combined)",
      value: fmtMoney(ledgerSummary.periodBankExpense),
      sub: "Sum of all other payment method expenses",
    },
    {
      key: "remaining-hand",
      label: "Remaining in Hand",
      value: fmtMoney(ledgerSummary.cashInHandNow),
      sub: ledgerSummary.isAllMonths
        ? `Base ${fmtMoney(ledgerSummary.cashOpening)} + All Cash Inc ${fmtMoney(ledgerSummary.monthlyCashIncome)}`
        : ledgerSummary.isCarriedForward && ledgerSummary.carriedFromMonth
          ? `Rolled from ${formatMonthLabel(ledgerSummary.carriedFromMonth)} + Cash Inc ${fmtMoney(ledgerSummary.monthlyCashIncome)}`
          : `Opening ${fmtMoney(ledgerSummary.cashOpening)} + Cash Inc ${fmtMoney(ledgerSummary.monthlyCashIncome)}`,
    },
    {
      key: "remaining-bank",
      label: "Remaining in Bank Account",
      value: fmtMoney(ledgerSummary.cashInAccountNow),
      sub: ledgerSummary.isAllMonths
        ? `Base ${fmtMoney(ledgerSummary.bankOpening)} + All Bank Inc ${fmtMoney(ledgerSummary.monthlyBankIncome)}`
        : ledgerSummary.isCarriedForward && ledgerSummary.carriedFromMonth
          ? `Rolled from ${formatMonthLabel(ledgerSummary.carriedFromMonth)} + Bank Inc ${fmtMoney(ledgerSummary.monthlyBankIncome)}`
          : `Opening ${fmtMoney(ledgerSummary.bankOpening)} + Bank Inc ${fmtMoney(ledgerSummary.monthlyBankIncome)}`,
    },
  ];

  const hasActiveCrossFilter =
    selectedCategory !== "all" ||
    selectedMethod !== "all" ||
    Boolean(selectedDate);

  return (
    <>
      <section className="mx-auto w-full max-w-6xl space-y-5 pb-12">
        {/* Month Selector + Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div
            role="group"
            aria-label="Month filter"
            className="inline-flex flex-wrap rounded-full border border-slate-200 bg-white p-1 shadow-xs"
          >
            {monthButtons.map((btn) => {
              const isActive = selectedMonth === btn.key;
              return (
                <button
                  key={btn.key}
                  type="button"
                  onClick={() => handleSelectMonth(btn.key)}
                  aria-pressed={isActive}
                  className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors ${
                    isActive
                      ? "bg-slate-900 text-white"
                      : "text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  {btn.label}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => handleSelectMonth("all")}
              aria-pressed={selectedMonth === "all"}
              className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors ${
                selectedMonth === "all"
                  ? "bg-slate-900 text-white"
                  : "text-slate-700 hover:bg-slate-100"
              }`}
            >
              All
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={openOpeningModal}
              className={ACTION_BUTTON_CLASS}
            >
              Opening Balance
            </button>
            <button
              type="button"
              onClick={() => void handleRefresh()}
              disabled={loading}
              className={ACTION_BUTTON_CLASS}
            >
              {loading ? "Syncing..." : "Refresh"}
            </button>
          </div>
        </div>

        {/* Uniform Non-Interactive Summary Cards */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {summaryCards.map((card) => (
            <div
              key={card.key}
              className="rounded-2xl border border-slate-200 bg-white p-4"
            >
              <p className="text-xs font-medium text-slate-600">{card.label}</p>
              <p className="mt-1 text-xl font-bold text-slate-900">
                {card.value}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">{card.sub}</p>
            </div>
          ))}
        </div>

        {hasActiveCrossFilter && (
          <div className="flex items-center justify-end">
            <button
              type="button"
              onClick={() => {
                setSelectedCategory("all");
                setSelectedMethod("all");
                setSelectedDate(null);
              }}
              className="rounded-full border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Clear filters
            </button>
          </div>
        )}

        {error && (
          <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </div>
        )}

        {/* Charts */}
        {loading && expenses.length === 0 ? (
          <div className="rounded-3xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
            Loading summary...
          </div>
        ) : (
          <div className="space-y-5">
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
              {/* Spend by Category Card + Category Filter */}
              <div className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm">
                <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="text-base font-semibold text-slate-900">
                      Spend by Category
                    </h2>
                    <p className="text-xs text-slate-500">
                      Click a category bar to filter the summary ·{" "}
                      {filteredExpenses.length}{" "}
                      {filteredExpenses.length === 1 ? "Entry" : "Entries"}
                    </p>
                  </div>

                  <select
                    aria-label="Filter by category"
                    value={selectedCategory}
                    onChange={(e) => setSelectedCategory(e.target.value)}
                    className="rounded-full border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-800 focus:border-[#4b918d] focus:outline-none"
                  >
                    <option value="all">
                      All Categories ({categories.length})
                    </option>
                    {categories.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>

                {categoryBreakdown.length === 0 ? (
                  <p className="py-6 text-center text-sm text-slate-400">
                    No category data for this filter.
                  </p>
                ) : (
                  <div className="space-y-4">
                    {categoryBreakdown.map((cat) => {
                      const active = selectedCategory === cat.name;
                      return (
                        <button
                          key={cat.name}
                          type="button"
                          onClick={() =>
                            setSelectedCategory((prev) =>
                              prev === cat.name ? "all" : cat.name,
                            )
                          }
                          className={`block w-full rounded-xl p-1.5 text-left transition-colors ${
                            active
                              ? "bg-slate-100 ring-1 ring-slate-300"
                              : "hover:bg-slate-50"
                          }`}
                        >
                          <div className="mb-1.5 flex items-center justify-between gap-2 text-xs">
                            <span className="inline-flex items-center gap-2 font-medium text-slate-800">
                              <span
                                className="h-2.5 w-2.5 rounded-full"
                                style={{ backgroundColor: cat.color }}
                              />
                              {cat.name}
                            </span>
                            <span className="font-medium text-slate-700">
                              {cat.amount.toFixed(2)} {primaryCurrency}{" "}
                              <span className="text-slate-400">
                                ({cat.pct}%)
                              </span>
                            </span>
                          </div>
                          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                            <div
                              className="h-full rounded-full transition-all"
                              style={{
                                width: `${cat.pct}%`,
                                backgroundColor: cat.color,
                              }}
                            />
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Daily Spend Rhythm Card + Payment Method Filter */}
              <div className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm">
                <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="text-base font-semibold text-slate-900">
                      Daily Spend Rhythm ({dailyRhythm.rangeLabel})
                    </h2>
                    <p className="text-xs text-slate-500">
                      {isAdjacentMonth && weekOffset === 0
                        ? "First week of month · Click any day to isolate totals"
                        : "Click any day to isolate its totals"}
                    </p>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      aria-label="Previous week"
                      onClick={() => {
                        setWeekOffset((w) => w - 1);
                        setSelectedDate(null);
                      }}
                      className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      ←
                    </button>
                    {weekOffset !== 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setWeekOffset(0);
                          setSelectedDate(null);
                        }}
                        className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                      >
                        {isAdjacentMonth ? "Week 1" : "Current"}
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label="Next week"
                      disabled={!isAdjacentMonth && weekOffset >= 0}
                      onClick={() => {
                        setWeekOffset((w) =>
                          isAdjacentMonth ? w + 1 : Math.min(0, w + 1),
                        );
                        setSelectedDate(null);
                      }}
                      className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      →
                    </button>
                  </div>
                </div>

                <div className="mb-4 flex justify-end">
                  <div className="inline-flex flex-wrap items-center gap-1 rounded-full border border-slate-200 bg-slate-100/90 p-1">
                    <button
                      type="button"
                      onClick={() => setSelectedMethod("all")}
                      className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                        selectedMethod === "all"
                          ? "bg-white text-slate-900 shadow-xs"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      All
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedMethod("Cash")}
                      className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                        selectedMethod === "Cash"
                          ? "bg-white text-slate-900 shadow-xs"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      Cash
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedMethod("Bank")}
                      className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                        selectedMethod === "Bank"
                          ? "bg-white text-slate-900 shadow-xs"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      Bank
                    </button>
                    {paymentMethods
                      .filter(
                        (m) =>
                          m !== "Cash" && !BANK_METHODS.has(m.toLowerCase()),
                      )
                      .map((method) => (
                        <button
                          key={method}
                          type="button"
                          onClick={() => setSelectedMethod(method)}
                          className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                            selectedMethod === method
                              ? "bg-white text-slate-900 shadow-xs"
                              : "text-slate-600 hover:text-slate-900"
                          }`}
                        >
                          {method}
                        </button>
                      ))}
                  </div>
                </div>

                <div className="grid grid-cols-7 items-end gap-2 pt-2">
                  {dailyRhythm.days.map((day) => {
                    const isSelected = selectedDate === day.dateKey;
                    return (
                      <button
                        key={day.dateKey}
                        type="button"
                        onClick={() =>
                          setSelectedDate((prev) =>
                            prev === day.dateKey ? null : day.dateKey,
                          )
                        }
                        className="group flex flex-col items-center gap-2"
                      >
                        <span className="text-[11px] font-medium text-slate-600">
                          {Math.round(day.total)}
                        </span>
                        <div className="relative flex h-32 w-full max-w-12 items-end overflow-hidden rounded-2xl bg-[#e7f1f0]">
                          <div
                            className={`w-full rounded-b-2xl transition-all ${
                              isSelected
                                ? "bg-slate-900"
                                : day.total > 0
                                  ? "bg-[#4b918d] group-hover:bg-[#3e7b77]"
                                  : "bg-[#4b918d]/30"
                            }`}
                            style={{ height: `${day.fillPct}%` }}
                          />
                        </div>
                        <span
                          className={`text-[11px] ${
                            isSelected
                              ? "font-semibold text-slate-900"
                              : "text-slate-500"
                          }`}
                        >
                          {day.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Conditional Selection Breakdown (only when a date or category is selected) */}
            {showSelectionDetails && (
              <div className="rounded-3xl border border-[#cde0de] bg-[#eef5f4]/80 p-5 shadow-sm">
                <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="text-xs font-semibold tracking-wide text-slate-700">
                      {selectionHeading}
                    </span>
                    <span className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-medium text-slate-600">
                      {filteredExpenses.length}{" "}
                      {filteredExpenses.length === 1 ? "item" : "items"}
                    </span>
                  </div>

                  <div className="flex items-center gap-3">
                    <span className="text-sm font-semibold text-slate-900">
                      {fmtMoney(selectionTotal)}
                    </span>
                    <Link
                      href={expensesHref}
                      className="text-xs font-medium text-[#3e7b77] hover:underline"
                    >
                      Open in Expenses
                    </Link>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedDate(null);
                        setSelectedCategory("all");
                      }}
                      className="rounded-full border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                    >
                      Clear
                    </button>
                  </div>
                </div>

                {filteredExpenses.length === 0 ? (
                  <div className="rounded-2xl border border-slate-200/80 bg-white px-4 py-6 text-center text-sm text-slate-500">
                    No expenses match this selection.
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {filteredExpenses.map((item) => {
                      const catName = item.category || "Uncategorized";
                      const dotColor =
                        colorByCategory.get(catName) ?? CATEGORY_COLORS[0];
                      const method = normalizePaymentMethod(item.paymentMethod);
                      const title =
                        item.title || item.description || item.note || catName;
                      const metaSub = [
                        item.merchant ? `@ ${item.merchant}` : null,
                        item.note && item.note !== title ? item.note : null,
                        !selectedDate && item.date ? item.date : null,
                      ]
                        .filter(Boolean)
                        .join(" · ");

                      return (
                        <div
                          key={item.id}
                          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/90 bg-white px-4 py-3"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-sm font-semibold text-slate-900">
                              {title}
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                              <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
                                <span
                                  className="h-2 w-2 rounded-full"
                                  style={{ backgroundColor: dotColor }}
                                />
                                {catName}
                              </span>
                              <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                                {method}
                              </span>
                              {metaSub && (
                                <span className="truncate">{metaSub}</span>
                              )}
                            </div>
                          </div>

                          <div className="whitespace-nowrap text-sm font-semibold text-slate-900">
                            {Number(item.amount || 0).toFixed(2)}{" "}
                            {(item.currency || primaryCurrency).toUpperCase()}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Opening Balance Modal */}
      {openingModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => {
            setIsEditingOpening(false);
            setOpeningModalOpen(false);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-6 shadow-xl"
          >
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Opening Ledger Balance
                </h2>
                {opening && !isEditingOpening && (
                  <p className="text-xs text-slate-500">
                    Read-only view · Unlock to adjust opening values
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsEditingOpening(false);
                  setOpeningModalOpen(false);
                }}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"
              >
                ✕
              </button>
            </div>

            {opening && !isEditingOpening ? (
              <div className="space-y-4">
                <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-500">Ledger Opening Date</span>
                    <span className="font-semibold text-slate-900">
                      {opening.openingDate}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-500">Cash in Hand Opening</span>
                    <span className="font-semibold text-slate-900">
                      {(opening.currency || "AED").toUpperCase()}{" "}
                      {Number(opening.cashOpening ?? 0).toFixed(2)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-500">
                      Cash in Account Opening
                    </span>
                    <span className="font-semibold text-slate-900">
                      {(opening.currency || "AED").toUpperCase()}{" "}
                      {Number(opening.bankOpening ?? 0).toFixed(2)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-500">Currency</span>
                    <span className="font-semibold text-slate-900">
                      {(opening.currency || "AED").toUpperCase()}
                    </span>
                  </div>
                  {opening.updatedAt && (
                    <div className="flex items-center justify-between border-t border-slate-200/80 pt-2 text-[11px] text-slate-500">
                      <span>Last updated</span>
                      <span>{opening.updatedAt}</span>
                    </div>
                  )}
                </div>

                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setOpeningModalOpen(false)}
                    className="rounded-xl px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100"
                  >
                    Close
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setOpeningError(null);
                      setIsEditingOpening(true);
                    }}
                    className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50"
                  >
                    Edit Opening
                  </button>
                </div>
              </div>
            ) : (
              <form
                onSubmit={(e) => void handleSaveOpening(e)}
                className="space-y-4"
              >
                {openingError && (
                  <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                    {openingError}
                  </div>
                )}

                {opening && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                    Updating the opening ledger overwrites the single base
                    anchor and recalculates rolled balances.
                  </div>
                )}

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Ledger Opening Date
                  </label>
                  <input
                    type="date"
                    required
                    value={openingDateInput}
                    onChange={(e) => setOpeningDateInput(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      Cash in Hand Opening
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      required
                      value={cashOpeningInput}
                      onChange={(e) => setCashOpeningInput(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      Cash in Account Opening
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      required
                      value={bankOpeningInput}
                      onChange={(e) => setBankOpeningInput(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Currency
                  </label>
                  <input
                    type="text"
                    maxLength={4}
                    value={openingCurrencyInput}
                    onChange={(e) =>
                      setOpeningCurrencyInput(e.target.value.toUpperCase())
                    }
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
                  />
                </div>

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={handleCancelOpeningEdit}
                    className="rounded-xl px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingOpening}
                    className="rounded-xl bg-[#4b918d] px-4 py-2 text-sm font-semibold text-white hover:bg-[#3e7b77] disabled:opacity-60"
                  >
                    {savingOpening ? "Saving..." : "Save Opening"}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </>
  );
}
