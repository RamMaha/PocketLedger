"use client";

import Image from "next/image";
// import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { clearExpensesEtagCache } from "@/lib/expensesClient";
import {
  DEFAULT_CATEGORIES,
  getTodayIsoDate,
  normalizePaymentMethod,
  STANDARD_PAYMENT_METHODS,
} from "@/lib/ledgerTypes";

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
  receiptFileId?: string;
  receiptMimeType?: string;
  receiptName?: string;
};

type ExpensesResponse =
  | Expense[]
  | {
      items?: Expense[];
      expenses?: Expense[];
    };

const MAX_RECEIPT_BYTES = 10 * 1024 * 1024; // 10 MB
const PAGE_SIZE = 10;

function normalizeCategoryKey(value: string): string {
  const cleaned = value.trim().toLowerCase().replace(/\s+/g, " ");
  if (cleaned === "mobile reacharge") return "mobile recharge";
  return cleaned;
}

function normalizeCategoryLabel(raw: string | undefined): string {
  const trimmed = raw?.trim().replace(/\s+/g, " ") ?? "";
  if (!trimmed) return "";
  const key = normalizeCategoryKey(trimmed);
  const matchedDefault = DEFAULT_CATEGORIES.find(
    (cat) => normalizeCategoryKey(cat) === key,
  );
  if (matchedDefault) return matchedDefault;
  if (key === "mobile recharge") return "Mobile Recharge";
  return trimmed;
}

function getCurrentMonthKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

function shiftMonthKey(monthKey: string, deltaMonths: number): string {
  const match = /^(\d{4})-(\d{2})$/.exec(monthKey);
  if (!match) return getCurrentMonthKey();
  const shifted = new Date(
    Number(match[1]),
    Number(match[2]) - 1 + deltaMonths,
    1,
  );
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

function extractExpenseMonthKey(expense: Expense): string | null {
  const raw = expense.date || expense.createdAt || expense.updatedAt || "";
  const match = /^(\d{4}-\d{2})/.exec(raw.trim());
  return match ? match[1] : null;
}

function normalizeExpenses(payload: ExpensesResponse): Expense[] {
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload.items)) return payload.items;
  return Array.isArray(payload.expenses) ? payload.expenses : [];
}

function sortExpenses(items: Expense[]): Expense[] {
  return [...items].sort((a, b) => {
    const aDate = a.date || a.updatedAt || a.createdAt || "";
    const bDate = b.date || b.updatedAt || b.createdAt || "";
    if (aDate !== bDate) return aDate < bDate ? 1 : -1;
    return b.id.localeCompare(a.id);
  });
}

function getReceiptHref(expense: Expense): string | null {
  if (expense.receiptFileId) {
    return `/api/expenses/${encodeURIComponent(expense.id)}/receipt?fileId=${encodeURIComponent(expense.receiptFileId)}`;
  }
  if (expense.receiptName) {
    return `/api/expenses/${encodeURIComponent(expense.id)}/receipt`;
  }
  return null;
}

function PencilIcon() {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="currentColor"
      className="h-4 w-4"
      aria-hidden="true"
    >
      <path d="M13.586 3.586a2 2 0 1 1 2.828 2.828l-.793.793-2.828-2.828.793-.793ZM11.379 5.793 3 14.172V17h2.828l8.38-8.379-2.83-2.828Z" />
    </svg>
  );
}

function TrashIcon() {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="currentColor"
      className="h-4 w-4"
      aria-hidden="true"
    >
      <path
        fillRule="evenodd"
        d="M8.75 1A2.75 2.75 0 0 0 6 3.75v.443c-.795.077-1.584.176-2.365.298a.75.75 0 1 0 .23 1.482l.149-.022.841 10.518A2.75 2.75 0 0 0 7.596 19h4.807a2.75 2.75 0 0 0 2.742-2.53l.841-10.52.149.023a.75.75 0 0 0 .23-1.482A41.03 41.03 0 0 0 14 4.193V3.75A2.75 2.75 0 0 0 11.25 1h-2.5ZM10 4c.84 0 1.673.025 2.5.075V3.75c0-.69-.56-1.25-1.25-1.25h-2.5c-.69 0-1.25.56-1.25 1.25v.325C8.327 4.025 9.16 4 10 4ZM8.58 7.72a.75.75 0 0 0-1.5.06l.3 7.5a.75.75 0 1 0 1.5-.06l-.3-7.5Zm4.34.06a.75.75 0 1 0-1.5-.06l.3 7.5a.75.75 0 1 0 1.5.06l.3-7.5Z"
        clipRule="evenodd"
      />
    </svg>
  );
}

function PaperclipIcon() {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="currentColor"
      className="h-3.5 w-3.5 shrink-0"
      aria-hidden="true"
    >
      <path
        fillRule="evenodd"
        d="M15.621 4.379a3 3 0 0 0-4.242 0l-7 7a3 3 0 0 0 4.241 4.243h.001l.497-.5a.75.75 0 0 1 1.064 1.057l-.498.501-.002.002a4.5 4.5 0 0 1-6.364-6.364l7-7a4.5 4.5 0 0 1 6.368 6.36l-3.455 3.553A2.625 2.625 0 1 1 9.52 9.52l3.45-3.451a.75.75 0 1 1 1.061 1.06l-3.45 3.451a1.125 1.125 0 0 0 1.587 1.595l3.454-3.553a3 3 0 0 0 0-4.242Z"
        clipRule="evenodd"
      />
    </svg>
  );
}

async function fetchExpensesList(bypassCache = false): Promise<Expense[]> {
  if (bypassCache) clearExpensesEtagCache();
  const res = await fetch("/api/expenses", {
    cache: bypassCache ? "no-store" : "default",
    credentials: "include",
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? "Failed to load expenses");
  }
  const payload = (await res.json()) as ExpensesResponse;
  const active = normalizeExpenses(payload).filter((e) => !e.deletedAt);
  return sortExpenses(active);
}

export function ExpensesManager() {
  const currentMonthKey = useMemo(() => getCurrentMonthKey(), []);
  const previousMonthKey = useMemo(
    () => shiftMonthKey(currentMonthKey, -1),
    [currentMonthKey],
  );
  const nextMonthKey = useMemo(
    () => shiftMonthKey(currentMonthKey, 1),
    [currentMonthKey],
  );

  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Filters & pagination
  const [selectedMonth, setSelectedMonth] = useState<string>(currentMonthKey);
  const [searchQuery, setSearchQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [methodFilter, setMethodFilter] = useState("all");
  const [page, setPage] = useState(1);

  // Modal state (Add / Edit)
  const [modalOpen, setModalOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [dateInput, setDateInput] = useState(getTodayIsoDate());
  const [amountInput, setAmountInput] = useState("");
  const [currencyInput, setCurrencyInput] = useState("AED");
  const [categoryInput, setCategoryInput] = useState("Food Expenses");
  const [categoryMenuOpen, setCategoryMenuOpen] = useState(false);
  const [categoryFilterText, setCategoryFilterText] = useState("");
  const [methodInput, setMethodInput] = useState("Cash");
  const [merchantInput, setMerchantInput] = useState("");
  const [noteInput, setNoteInput] = useState("");

  // Guard against closing modal when dragging text from right to left across inputs
  const backdropMouseDownRef = useRef(false);
  const categoryBoxRef = useRef<HTMLDivElement | null>(null);

  // Receipt attachment state
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [receiptPreviewUrl, setReceiptPreviewUrl] = useState<string | null>(
    null,
  );
  const [isDragOver, setIsDragOver] = useState(false);
  const [existingReceipt, setExistingReceipt] = useState<{
    fileId?: string;
    name: string;
    mimeType?: string;
    href: string | null;
  } | null>(null);
  const [removeExistingReceipt, setRemoveExistingReceipt] = useState(false);

  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [driveAuthUrl, setDriveAuthUrl] = useState<string | null>(null);

  const clearSelectedReceiptFile = useCallback(() => {
    setReceiptFile(null);
    setReceiptPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  }, []);

  const closeModal = useCallback(() => {
    setModalOpen(false);
    setEditingExpense(null);
    setExistingReceipt(null);
    setRemoveExistingReceipt(false);
    setFormError(null);
    setDriveAuthUrl(null);
    setIsDragOver(false);
    setCategoryMenuOpen(false);
    setCategoryFilterText("");
    backdropMouseDownRef.current = false;
    clearSelectedReceiptFile();
  }, [clearSelectedReceiptFile]);

  useEffect(() => {
    return () => {
      if (receiptPreviewUrl) URL.revokeObjectURL(receiptPreviewUrl);
    };
  }, [receiptPreviewUrl]);

  useEffect(() => {
    if (!modalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (categoryMenuOpen) {
          setCategoryMenuOpen(false);
        } else {
          closeModal();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [modalOpen, categoryMenuOpen, closeModal]);

  useEffect(() => {
    if (!categoryMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (
        categoryBoxRef.current &&
        !categoryBoxRef.current.contains(e.target as Node)
      ) {
        setCategoryMenuOpen(false);
        setCategoryFilterText("");
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [categoryMenuOpen]);

  const loadExpenses = useCallback(async (bypassCache = false) => {
    setLoading(true);
    setError(null);
    try {
      const items = await fetchExpensesList(bypassCache);
      setExpenses(items);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load expenses");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;

    fetchExpensesList(false)
      .then((items) => {
        if (cancelled) return;
        setExpenses(items);
        setError(null);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(
          err instanceof Error ? err.message : "Failed to load expenses",
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const monthExpenses = useMemo(() => {
    if (selectedMonth === "all") return expenses;
    return expenses.filter(
      (item) => extractExpenseMonthKey(item) === selectedMonth,
    );
  }, [expenses, selectedMonth]);

  const categories = useMemo(() => {
    const byKey = new Map<string, string>();

    const addCategory = (raw: string | undefined, preferExisting = false) => {
      const label = normalizeCategoryLabel(raw);
      if (!label) return;
      const key = normalizeCategoryKey(label);
      if (!byKey.has(key) || !preferExisting) {
        byKey.set(key, label);
      }
    };

    for (const item of DEFAULT_CATEGORIES) addCategory(item, false);
    for (const item of expenses) addCategory(item.category, true);

    return Array.from(byKey.values()).sort((a, b) => a.localeCompare(b));
  }, [expenses]);

  const filteredCategoryOptions = useMemo(() => {
    const q = categoryFilterText.trim().toLowerCase();
    if (!q) return categories;
    return categories.filter((c) => c.toLowerCase().includes(q));
  }, [categories, categoryFilterText]);

  const paymentMethods = useMemo(() => {
    const set = new Set<string>(STANDARD_PAYMENT_METHODS);
    for (const item of monthExpenses) {
      if (item.paymentMethod)
        set.add(normalizePaymentMethod(item.paymentMethod));
    }
    return Array.from(set);
  }, [monthExpenses]);

  const filteredExpenses = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filterKey = normalizeCategoryKey(categoryFilter);
    return monthExpenses.filter((item) => {
      if (
        categoryFilter !== "all" &&
        normalizeCategoryKey(item.category ?? "") !== filterKey
      ) {
        return false;
      }
      if (methodFilter !== "all") {
        if (normalizePaymentMethod(item.paymentMethod) !== methodFilter) {
          return false;
        }
      }
      if (q) {
        const hay =
          `${item.note ?? ""} ${item.merchant ?? ""} ${item.category ?? ""} ${item.paymentMethod ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [monthExpenses, categoryFilter, methodFilter, searchQuery]);

  const totalPages = Math.max(
    1,
    Math.ceil(filteredExpenses.length / PAGE_SIZE),
  );
  const safePage = Math.min(page, totalPages);
  const paginatedExpenses = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredExpenses.slice(start, start + PAGE_SIZE);
  }, [filteredExpenses, safePage]);

  const totalFiltered = useMemo(
    () => filteredExpenses.reduce((sum, e) => sum + (Number(e.amount) || 0), 0),
    [filteredExpenses],
  );

  const primaryCurrency =
    filteredExpenses[0]?.currency ||
    monthExpenses[0]?.currency ||
    expenses[0]?.currency ||
    "AED";

  const handleSelectMonth = (monthKey: string) => {
    setSelectedMonth(monthKey);
    setCategoryFilter("all");
    setMethodFilter("all");
    setPage(1);
    setConfirmDeleteId(null);
  };

  const applyReceiptFile = useCallback(
    (file: File | null) => {
      setFormError(null);
      setDriveAuthUrl(null);
      if (!file) {
        clearSelectedReceiptFile();
        return;
      }
      if (file.size > MAX_RECEIPT_BYTES) {
        setFormError("Receipt file must be 10 MB or smaller.");
        clearSelectedReceiptFile();
        return;
      }
      setReceiptFile(file);
      setRemoveExistingReceipt(false);
      setReceiptPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return file.type.startsWith("image/")
          ? URL.createObjectURL(file)
          : null;
      });
    },
    [clearSelectedReceiptFile],
  );

  const openAddModal = () => {
    setFormError(null);
    setDriveAuthUrl(null);
    setEditingExpense(null);
    setDateInput(getTodayIsoDate());
    setAmountInput("");
    setCurrencyInput(primaryCurrency.toUpperCase());
    setCategoryInput("Food Expenses");
    setCategoryFilterText("");
    setCategoryMenuOpen(false);
    setMethodInput("Cash");
    setMerchantInput("");
    setNoteInput("");
    setExistingReceipt(null);
    setRemoveExistingReceipt(false);
    clearSelectedReceiptFile();
    setModalOpen(true);
  };

  const openEditModal = (expense: Expense) => {
    setFormError(null);
    setDriveAuthUrl(null);
    setEditingExpense(expense);
    setDateInput(expense.date || getTodayIsoDate());
    setAmountInput(String(expense.amount ?? ""));
    setCurrencyInput((expense.currency || primaryCurrency).toUpperCase());
    setCategoryInput(
      normalizeCategoryLabel(expense.category) || "Food Expenses",
    );
    setCategoryFilterText("");
    setCategoryMenuOpen(false);
    setMethodInput(normalizePaymentMethod(expense.paymentMethod) || "Cash");
    setMerchantInput(expense.merchant || "");
    setNoteInput(expense.note || expense.description || expense.title || "");

    const hasReceipt = Boolean(expense.receiptFileId || expense.receiptName);
    setExistingReceipt(
      hasReceipt
        ? {
            fileId: expense.receiptFileId,
            name: expense.receiptName || expense.receiptFileId || "Receipt",
            mimeType: expense.receiptMimeType,
            href: getReceiptHref(expense),
          }
        : null,
    );
    setRemoveExistingReceipt(false);
    clearSelectedReceiptFile();
    setModalOpen(true);
  };

  const handleSaveExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setDriveAuthUrl(null);

    const amount = Number(amountInput);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateInput.trim())) {
      setFormError("Date must be YYYY-MM-DD.");
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      setFormError("Amount must be greater than 0.");
      return;
    }

    const normalizedCurrency = currencyInput.trim().toUpperCase() || "AED";
    const normalizedCategory =
      normalizeCategoryLabel(categoryInput) || "Uncategorized";
    const trimmedMerchant = merchantInput.trim();
    const trimmedNote = noteInput.trim();

    setSaving(true);
    try {
      const url = editingExpense
        ? `/api/expenses/${encodeURIComponent(editingExpense.id)}`
        : "/api/expenses";
      const method = editingExpense ? "PUT" : "POST";

      let res: Response;
      if (receiptFile || removeExistingReceipt) {
        const formData = new FormData();
        formData.append("date", dateInput.trim());
        formData.append("amount", String(amount));
        formData.append("currency", normalizedCurrency);
        formData.append("category", normalizedCategory);
        formData.append("paymentMethod", methodInput);
        if (trimmedMerchant) formData.append("merchant", trimmedMerchant);
        if (trimmedNote) formData.append("note", trimmedNote);
        if (receiptFile) formData.append("receipt", receiptFile);
        if (removeExistingReceipt) formData.append("removeReceipt", "true");

        res = await fetch(url, {
          method,
          credentials: "include",
          body: formData,
        });
      } else {
        res = await fetch(url, {
          method,
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({
            date: dateInput.trim(),
            amount,
            currency: normalizedCurrency,
            category: normalizedCategory,
            paymentMethod: methodInput,
            merchant: trimmedMerchant || undefined,
            note: trimmedNote || undefined,
          }),
        });
      }

      const body = (await res.json().catch(() => ({}))) as {
        error?: string;
        code?: string;
        authUrl?: string;
      };
      if (!res.ok) {
        if (res.status === 409 && body.code === "DRIVE_RECONSENT_REQUIRED") {
          setDriveAuthUrl(
            body.authUrl || "/api/auth/google/drive?returnTo=/expenses",
          );
          setFormError(
            body.error ?? "Connect Google Drive to upload receipts.",
          );
          return;
        }
        throw new Error(body.error ?? "Failed to save expense");
      }

      const savedMonth = dateInput.trim().slice(0, 7);
      closeModal();
      if (
        selectedMonth !== "all" &&
        savedMonth &&
        savedMonth !== selectedMonth
      ) {
        setSelectedMonth(savedMonth);
      }
      setPage(1);
      await loadExpenses(true);
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : "Failed to save expense",
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteExpense = async (expense: Expense) => {
    setDeletingId(expense.id);
    setError(null);
    try {
      const res = await fetch(
        `/api/expenses/${encodeURIComponent(expense.id)}`,
        {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ baseUpdatedAt: expense.updatedAt }),
        },
      );
      if (res.status === 409) {
        setError(
          "This expense changed elsewhere. Refresh before deleting again.",
        );
        return;
      }
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error ?? "Failed to delete expense");
      }
      setExpenses((prev) => prev.filter((item) => item.id !== expense.id));
      setConfirmDeleteId(null);
      clearExpensesEtagCache();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete expense");
    } finally {
      setDeletingId(null);
    }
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

  return (
    <>
      <section className="mx-auto w-full max-w-6xl space-y-5 pb-12">
        <div className="w-full rounded-3xl border border-slate-200 bg-white shadow-xl">
          {/* Header */}
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 px-6 py-5">
            <div>
              <h1 className="text-lg font-semibold text-slate-900">Expenses</h1>
              <p className="mt-0.5 text-sm text-slate-600">
                Total: {totalFiltered.toFixed(2)} {primaryCurrency} (
                {filteredExpenses.length} items)
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div
                role="group"
                aria-label="Month filter"
                className="inline-flex flex-wrap rounded-full border border-slate-200 bg-slate-50 p-0.5"
              >
                {monthButtons.map((btn) => {
                  const isActive = selectedMonth === btn.key;
                  return (
                    <button
                      key={btn.key}
                      type="button"
                      onClick={() => handleSelectMonth(btn.key)}
                      aria-pressed={isActive}
                      className={`rounded-full px-3 py-1.5 text-xs font-medium transition-colors ${
                        isActive
                          ? "bg-slate-900 text-white"
                          : "text-slate-700 hover:bg-white"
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
                  className={`rounded-full px-3 py-1.5 text-xs font-medium transition-colors ${
                    selectedMonth === "all"
                      ? "bg-slate-900 text-white"
                      : "text-slate-700 hover:bg-white"
                  }`}
                >
                  All
                </button>
              </div>

              <button
                type="button"
                onClick={() => void loadExpenses(true)}
                disabled={loading}
                className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                {loading ? "Syncing..." : "Refresh"}
              </button>
              <button
                type="button"
                onClick={openAddModal}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#4b918d] px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-[#3e7b77]"
              >
                + Add Expense
              </button>
            </div>
          </div>

          {/* Filters + Table */}
          <div className="space-y-4 p-6">
            <div className="flex flex-wrap items-center gap-3">
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setPage(1);
                }}
                placeholder="Search expenses..."
                className="min-w-56 flex-1 rounded-full border border-slate-200 bg-white px-4 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#4b918d] focus:outline-none sm:max-w-xs"
              />

              <select
                aria-label="Filter expenses by category"
                value={categoryFilter}
                onChange={(e) => {
                  setCategoryFilter(e.target.value);
                  setPage(1);
                }}
                className="rounded-full border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-800 focus:border-[#4b918d] focus:outline-none"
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

              <div className="inline-flex flex-wrap items-center gap-1 rounded-full border border-slate-200 bg-slate-100/90 p-1">
                <button
                  type="button"
                  onClick={() => {
                    setMethodFilter("all");
                    setPage(1);
                  }}
                  className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                    methodFilter === "all"
                      ? "bg-white text-slate-900 shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  All Methods
                </button>
                {paymentMethods.map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => {
                      setMethodFilter(m);
                      setPage(1);
                    }}
                    className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                      methodFilter === m
                        ? "bg-white text-slate-900 shadow-xs"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>

            {error && (
              <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                {error}
              </div>
            )}

            {loading && expenses.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-500">
                Loading expenses...
              </div>
            ) : filteredExpenses.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-8 text-center text-sm text-slate-500">
                No expenses found for{" "}
                {selectedMonth === "all"
                  ? "any month"
                  : formatMonthLabel(selectedMonth)}
                .
              </div>
            ) : (
              <>
                <div className="overflow-x-auto rounded-2xl border border-slate-200">
                  <table className="min-w-full text-left text-sm">
                    <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      <tr>
                        <th className="px-4 py-3 font-medium">Item</th>
                        <th className="px-4 py-3 font-medium">Category</th>
                        <th className="px-4 py-3 font-medium">Date</th>
                        <th className="px-4 py-3 text-right font-medium">
                          Amount
                        </th>
                        <th className="px-4 py-3 text-right font-medium">
                          Actions
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {paginatedExpenses.map((expense, index) => {
                        const noteText =
                          expense.note ||
                          expense.merchant ||
                          expense.title ||
                          expense.description ||
                          "Expense";
                        const receiptHref = getReceiptHref(expense);
                        const isMostRecent = safePage === 1 && index === 0;
                        const isConfirming = confirmDeleteId === expense.id;
                        const isDeleting = deletingId === expense.id;
                        const rowBg = isMostRecent
                          ? "bg-amber-50/70 hover:bg-amber-50"
                          : index % 2 === 1
                            ? "bg-slate-100/80 hover:bg-slate-200/70"
                            : "bg-white hover:bg-slate-50";

                        return (
                          <tr key={expense.id} className={rowBg}>
                            <td className="px-4 py-3 text-slate-900">
                              <div className="flex items-center gap-1.5">
                                <span>{noteText}</span>
                                {isMostRecent && (
                                  <span className="rounded-full bg-slate-900 px-2 py-0.5 text-[10px] font-medium text-white">
                                    Latest
                                  </span>
                                )}
                                {(expense.receiptFileId ||
                                  expense.receiptName) && (
                                  <span
                                    title={
                                      expense.receiptName || "Receipt attached"
                                    }
                                    className="inline-flex items-center text-[#4b918d]"
                                  >
                                    <PaperclipIcon />
                                  </span>
                                )}
                              </div>
                              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                                <span>
                                  {normalizePaymentMethod(
                                    expense.paymentMethod,
                                  )}
                                </span>
                                {expense.merchant && (
                                  <span>· {expense.merchant}</span>
                                )}
                                {receiptHref && (
                                  <a
                                    href={receiptHref}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="text-[#3e7b77] underline-offset-2 hover:underline"
                                  >
                                    {expense.receiptName || "Receipt"}
                                  </a>
                                )}
                              </div>
                            </td>
                            <td className="px-4 py-3 text-slate-600">
                              {normalizeCategoryLabel(expense.category) ||
                                "Uncategorized"}
                            </td>
                            <td className="whitespace-nowrap px-4 py-3 text-slate-600">
                              {expense.date || "—"}
                            </td>
                            <td className="whitespace-nowrap px-4 py-3 text-right font-medium text-slate-900">
                              {(
                                expense.currency || primaryCurrency
                              ).toUpperCase()}{" "}
                              {Number(expense.amount || 0).toFixed(2)}
                            </td>
                            <td className="whitespace-nowrap px-4 py-3 text-right">
                              {isConfirming ? (
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    disabled={isDeleting}
                                    onClick={() =>
                                      void handleDeleteExpense(expense)
                                    }
                                    className="rounded-lg bg-red-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-red-700 disabled:opacity-50"
                                  >
                                    {isDeleting ? "Deleting..." : "Confirm"}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isDeleting}
                                    onClick={() => setConfirmDeleteId(null)}
                                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              ) : (
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => openEditModal(expense)}
                                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:border-[#4b918d] hover:text-[#3e7b77]"
                                  >
                                    <PencilIcon />
                                    <span className="hidden sm:inline">
                                      Edit
                                    </span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setConfirmDeleteId(expense.id)
                                    }
                                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-red-600 hover:border-red-200 hover:bg-red-50"
                                  >
                                    <TrashIcon />
                                    <span className="hidden sm:inline">
                                      Delete
                                    </span>
                                  </button>
                                </div>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-sm text-slate-600">
                  <span>
                    Showing {(safePage - 1) * PAGE_SIZE + 1}–
                    {Math.min(safePage * PAGE_SIZE, filteredExpenses.length)} of{" "}
                    {filteredExpenses.length}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      disabled={safePage <= 1 || loading}
                      className="rounded-xl border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 disabled:opacity-50"
                    >
                      Previous
                    </button>
                    <span className="px-2 text-xs font-medium text-slate-700">
                      Page {safePage} of {totalPages}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setPage((p) => Math.min(totalPages, p + 1))
                      }
                      disabled={safePage >= totalPages || loading}
                      className="rounded-xl border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 disabled:opacity-50"
                    >
                      Next
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </section>

      {/* Wide Add / Edit Expense Modal */}
      {modalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          onMouseDown={(e) => {
            backdropMouseDownRef.current = e.target === e.currentTarget;
          }}
          onClick={(e) => {
            const shouldClose =
              backdropMouseDownRef.current && e.target === e.currentTarget;
            backdropMouseDownRef.current = false;
            if (shouldClose) closeModal();
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]"
        >
          <div
            onMouseDown={() => {
              backdropMouseDownRef.current = false;
            }}
            className="max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-3xl border border-slate-200 bg-white p-6 shadow-xl sm:p-8"
          >
            <div className="mb-6 flex items-center justify-between">
              <h2 className="text-lg font-semibold text-slate-900">
                {editingExpense ? "Edit Expense" : "Add Expense"}
              </h2>
              <button
                type="button"
                onClick={closeModal}
                aria-label="Close modal"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                ✕
              </button>
            </div>

            <form
              onSubmit={(e) => void handleSaveExpense(e)}
              className="space-y-5"
            >
              {formError && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-700">
                  <span>{formError}</span>
                  {driveAuthUrl && (
                    <a
                      href={driveAuthUrl}
                      className="shrink-0 rounded-lg bg-[#4b918d] px-3 py-1.5 font-semibold text-white hover:bg-[#3e7b77]"
                    >
                      Connect Google Drive
                    </a>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-700">
                    Amount
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={amountInput}
                    onChange={(e) => setAmountInput(e.target.value)}
                    placeholder="0.00"
                    className="w-full rounded-xl border border-slate-200 px-4 py-2.5 text-sm focus:border-[#4b918d] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-700">
                    Currency
                  </label>
                  <input
                    type="text"
                    maxLength={4}
                    value={currencyInput}
                    onChange={(e) =>
                      setCurrencyInput(e.target.value.toUpperCase())
                    }
                    className="w-full rounded-xl border border-slate-200 px-4 py-2.5 text-sm focus:border-[#4b918d] focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div ref={categoryBoxRef} className="relative">
                  <label
                    htmlFor="expense-category-input"
                    className="mb-1.5 block text-xs font-medium text-slate-700"
                  >
                    Category
                  </label>
                  <div className="relative">
                    <input
                      id="expense-category-input"
                      type="text"
                      required
                      autoComplete="off"
                      value={
                        categoryMenuOpen ? categoryFilterText : categoryInput
                      }
                      placeholder={
                        categoryMenuOpen
                          ? categoryInput || "Type to filter categories..."
                          : "Select or type category"
                      }
                      onFocus={() => {
                        setCategoryFilterText("");
                        setCategoryMenuOpen(true);
                      }}
                      onChange={(e) => {
                        const val = e.target.value;
                        setCategoryFilterText(val);
                        setCategoryInput(val);
                        setCategoryMenuOpen(true);
                      }}
                      className="w-full rounded-xl border border-slate-200 py-2.5 pl-4 pr-10 text-sm focus:border-[#4b918d] focus:outline-none"
                    />
                    <button
                      type="button"
                      tabIndex={-1}
                      aria-label="Toggle category list"
                      onClick={() => {
                        setCategoryFilterText("");
                        setCategoryMenuOpen((open) => !open);
                      }}
                      className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-500 hover:text-slate-800"
                    >
                      ▾
                    </button>
                  </div>

                  {categoryMenuOpen && (
                    <div
                      role="listbox"
                      aria-label="Categories"
                      className="absolute z-30 mt-1.5 max-h-60 w-full overflow-y-auto rounded-2xl border border-slate-200 bg-white py-1.5 shadow-lg"
                    >
                      {filteredCategoryOptions.length === 0 ? (
                        <div className="px-4 py-2 text-xs text-slate-400">
                          No matching categories — press Save to use &ldquo;
                          {categoryFilterText.trim()}&rdquo;
                        </div>
                      ) : (
                        filteredCategoryOptions.map((cat) => {
                          const isSelected =
                            normalizeCategoryKey(cat) ===
                            normalizeCategoryKey(categoryInput);
                          return (
                            <button
                              key={cat}
                              type="button"
                              role="option"
                              aria-selected={isSelected}
                              onMouseDown={(e) => e.preventDefault()}
                              onClick={() => {
                                setCategoryInput(cat);
                                setCategoryFilterText("");
                                setCategoryMenuOpen(false);
                              }}
                              className={`flex w-full items-center justify-between px-4 py-2 text-left text-sm transition-colors ${
                                isSelected
                                  ? "bg-[#4b918d]/10 font-medium text-[#2f6663]"
                                  : "text-slate-700 hover:bg-slate-50"
                              }`}
                            >
                              <span>{cat}</span>
                              {isSelected && (
                                <span className="text-xs font-semibold">✓</span>
                              )}
                            </button>
                          );
                        })
                      )}
                    </div>
                  )}
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-700">
                    Date
                  </label>
                  <input
                    type="date"
                    required
                    value={dateInput}
                    onChange={(e) => setDateInput(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-4 py-2.5 text-sm focus:border-[#4b918d] focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-700">
                    Merchant (optional)
                  </label>
                  <input
                    type="text"
                    value={merchantInput}
                    onChange={(e) => setMerchantInput(e.target.value)}
                    placeholder="Carrefour, ENOC..."
                    className="w-full rounded-xl border border-slate-200 px-4 py-2.5 text-sm focus:border-[#4b918d] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-700">
                    Payment Method
                  </label>
                  <select
                    value={methodInput}
                    onChange={(e) => setMethodInput(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-4 py-2.5 text-sm focus:border-[#4b918d] focus:outline-none"
                  >
                    {STANDARD_PAYMENT_METHODS.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700">
                  Note (optional)
                </label>
                <input
                  type="text"
                  value={noteInput}
                  onChange={(e) => setNoteInput(e.target.value)}
                  placeholder="Description of expense"
                  className="w-full rounded-xl border border-slate-200 px-4 py-2.5 text-sm focus:border-[#4b918d] focus:outline-none"
                />
              </div>

              {/* Receipt Attachment with drag-and-drop */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="expense-receipt-input"
                    className="text-xs font-medium text-slate-700"
                  >
                    Receipt (JPG, PNG, WEBP, or PDF · max 10 MB)
                  </label>
                  {receiptFile && (
                    <button
                      type="button"
                      onClick={clearSelectedReceiptFile}
                      className="text-xs font-medium text-slate-500 hover:text-slate-800"
                    >
                      Clear
                    </button>
                  )}
                </div>

                {existingReceipt && !removeExistingReceipt && !receiptFile && (
                  <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs">
                    <div className="flex min-w-0 items-center gap-2 text-slate-700">
                      <PaperclipIcon />
                      {existingReceipt.href ? (
                        <a
                          href={existingReceipt.href}
                          target="_blank"
                          rel="noreferrer"
                          className="truncate font-medium text-[#3e7b77] hover:underline"
                        >
                          {existingReceipt.name}
                        </a>
                      ) : (
                        <span className="truncate font-medium">
                          {existingReceipt.name}
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => setRemoveExistingReceipt(true)}
                      className="shrink-0 rounded-lg px-2.5 py-1 font-medium text-red-600 hover:bg-red-50"
                    >
                      Remove
                    </button>
                  </div>
                )}

                {removeExistingReceipt && !receiptFile && (
                  <div className="flex items-center justify-between rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-800">
                    <span>Receipt will be removed on save.</span>
                    <button
                      type="button"
                      onClick={() => setRemoveExistingReceipt(false)}
                      className="font-semibold underline"
                    >
                      Undo
                    </button>
                  </div>
                )}

                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDragOver(true);
                  }}
                  onDragLeave={() => setIsDragOver(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setIsDragOver(false);
                    applyReceiptFile(e.dataTransfer.files?.[0] ?? null);
                  }}
                  className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed px-4 py-3.5 text-xs transition-colors ${
                    isDragOver
                      ? "border-[#4b918d] bg-[#4b918d]/5"
                      : "border-slate-300 bg-slate-50/70"
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2 text-slate-600">
                    <PaperclipIcon />
                    <span className="truncate">
                      {receiptFile
                        ? `${receiptFile.name} (${(receiptFile.size / 1024).toFixed(1)} KB)`
                        : "Drag & drop a receipt here, or choose a file"}
                    </span>
                  </div>
                  <label
                    htmlFor="expense-receipt-input"
                    className="cursor-pointer rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 font-medium text-slate-700 hover:bg-slate-100"
                  >
                    Choose Receipt
                  </label>
                  <input
                    ref={fileInputRef}
                    id="expense-receipt-input"
                    type="file"
                    accept="image/*,application/pdf"
                    onChange={(e) =>
                      applyReceiptFile(e.target.files?.[0] ?? null)
                    }
                    className="sr-only"
                  />
                </div>

                {receiptPreviewUrl && (
                  <div className="relative h-44 w-full overflow-hidden rounded-xl border border-slate-200 bg-slate-100">
                    <Image
                      src={receiptPreviewUrl}
                      alt="Receipt preview"
                      fill
                      unoptimized
                      className="object-contain"
                    />
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={closeModal}
                  className="rounded-xl px-4 py-2.5 text-sm font-medium text-slate-600 hover:bg-slate-100"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#4b918d] px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-[#3e7b77] disabled:opacity-60"
                >
                  <span>✓</span>
                  <span>
                    {saving
                      ? "Saving..."
                      : editingExpense
                        ? "Update Expense"
                        : "Add Expense"}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
