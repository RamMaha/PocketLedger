"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

export type IncomeEntry = {
  id: string;
  userId?: string;
  date: string;
  amount: number;
  currency?: string;
  accountType: "Cash" | "Bank";
  source?: string;
  note?: string;
  createdAt?: string;
  updatedAt?: string;
};

type IncomeResponse =
  | IncomeEntry[]
  | {
      items?: IncomeEntry[];
      incomes?: IncomeEntry[];
    };

const PAGE_SIZE = 10;

function getTodayIsoDate(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function toMonthKeyFromDate(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

function shiftMonthKey(monthKey: string, deltaMonths: number): string {
  const match = /^(\d{4})-(\d{2})$/.exec(monthKey);
  if (!match) return "";
  const shifted = new Date(
    Number(match[1]),
    Number(match[2]) - 1 + deltaMonths,
    1,
  );
  return toMonthKeyFromDate(shifted);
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

function extractIncomeMonthKey(entry: IncomeEntry): string | null {
  const raw = entry.date || entry.createdAt || entry.updatedAt || "";
  const match = /^(\d{4}-\d{2})/.exec(raw.trim());
  return match ? match[1] : null;
}

function normalizeIncomes(payload: IncomeResponse): IncomeEntry[] {
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload.items)) return payload.items;
  return Array.isArray(payload.incomes) ? payload.incomes : [];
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
        d="M8.75 1A2.75 2.75 0 0 0 6 3.75v.443c-.795.077-1.584.176-2.365.298a.75.75 0 1 0 .23 1.482l.149-.022.841 10.518A2.75 2.75 0 0 0 7.596 19h4.807a2.75 2.75 0 0 0 2.742-2.53l.841-10.52.149.023a.75.75 0 0 0 .23-1.482A41.03 41.03 0 0 0 14 4.193V3.75A2.75 2.75 0 0 0 11.25 1h-2.5ZM10 4c.84 0 1.673.025 2.5.075V3.75c0-.69-.56-1.25-1.25-1.25h-2.5c-.69 0-1.25.56-1.25 1.25v.325C8.327 4.025 9.16 4 10 4ZM8.58 7.72a.75.75 0 0 0-1.5.06l.3 7.5a.75.75 0 1 0 1.5-.06l-.3-7.5Zm4.34.06a.75.75 0 1 0-1.5-.06l-.3 7.5a.75.75 0 1 0 1.5.06l.3-7.5Z"
        clipRule="evenodd"
      />
    </svg>
  );
}

async function fetchIncomesList(): Promise<IncomeEntry[]> {
  const res = await fetch("/api/income", {
    cache: "no-store",
    credentials: "include",
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? "Failed to load income entries");
  }
  const payload = (await res.json()) as IncomeResponse;
  return [...normalizeIncomes(payload)].sort((a, b) =>
    a.date < b.date ? 1 : a.date > b.date ? -1 : b.id.localeCompare(a.id),
  );
}

export function IncomeManager() {
  const [currentMonthKey, setCurrentMonthKey] = useState("");
  const previousMonthKey = useMemo(
    () => (currentMonthKey ? shiftMonthKey(currentMonthKey, -1) : ""),
    [currentMonthKey],
  );
  const nextMonthKey = useMemo(
    () => (currentMonthKey ? shiftMonthKey(currentMonthKey, 1) : ""),
    [currentMonthKey],
  );

  const [incomes, setIncomes] = useState<IncomeEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [selectedMonth, setSelectedMonth] = useState<string>("");
  const [searchQuery, setSearchQuery] = useState("");
  const [accountFilter, setAccountFilter] = useState<"all" | "Bank" | "Cash">(
    "all",
  );
  const [page, setPage] = useState(1);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<IncomeEntry | null>(null);
  const [dateInput, setDateInput] = useState("");
  const [amountInput, setAmountInput] = useState("");
  const [accountType, setAccountType] = useState<"Cash" | "Bank">("Bank");
  const [currencyInput, setCurrencyInput] = useState("AED");
  const [sourceInput, setSourceInput] = useState("");
  const [noteInput, setNoteInput] = useState("");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const backdropMouseDownRef = useRef(false);
  const monthFilterTouchedRef = useRef(false);

  const monthIncomes = useMemo(() => {
    if (!selectedMonth || selectedMonth === "all") return incomes;
    return incomes.filter(
      (item) => extractIncomeMonthKey(item) === selectedMonth,
    );
  }, [incomes, selectedMonth]);

  const filteredIncomes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return monthIncomes.filter((item) => {
      if (accountFilter !== "all" && item.accountType !== accountFilter) {
        return false;
      }
      if (q) {
        const hay =
          `${item.source ?? ""} ${item.note ?? ""} ${item.accountType ?? ""} ${item.date ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [monthIncomes, accountFilter, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredIncomes.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginatedIncomes = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredIncomes.slice(start, start + PAGE_SIZE);
  }, [filteredIncomes, safePage]);

  const totals = useMemo(() => {
    let cash = 0;
    let bank = 0;
    for (const item of filteredIncomes) {
      const amt = Number(item.amount) || 0;
      if (item.accountType === "Cash") cash += amt;
      else bank += amt;
    }
    return { cash, bank, total: cash + bank };
  }, [filteredIncomes]);

  const primaryCurrency =
    filteredIncomes[0]?.currency ||
    monthIncomes[0]?.currency ||
    incomes[0]?.currency ||
    "AED";

  const resetToAddForm = useCallback(() => {
    setEditingEntry(null);
    setFormError(null);
    setDateInput(getTodayIsoDate(new Date()));
    setAmountInput("");
    setAccountType("Bank");
    setCurrencyInput(primaryCurrency.toUpperCase());
    setSourceInput("");
    setNoteInput("");
  }, [primaryCurrency]);

  const openAddModal = () => {
    resetToAddForm();
    backdropMouseDownRef.current = false;
    setModalOpen(true);
  };

  const startEdit = (entry: IncomeEntry) => {
    setEditingEntry(entry);
    setFormError(null);
    setDateInput(entry.date);
    setAmountInput(String(entry.amount));
    setAccountType(entry.accountType);
    setCurrencyInput((entry.currency || primaryCurrency).toUpperCase());
    setSourceInput(entry.source || "");
    setNoteInput(entry.note || "");
    backdropMouseDownRef.current = false;
    setModalOpen(true);
  };

  const closeModal = useCallback(() => {
    setModalOpen(false);
    setEditingEntry(null);
    setFormError(null);
    backdropMouseDownRef.current = false;
  }, []);

  useEffect(() => {
    if (!modalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeModal();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [modalOpen, closeModal]);

  const loadIncomes = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const sorted = await fetchIncomesList();
      const nowMonth = toMonthKeyFromDate(new Date());
      setCurrentMonthKey(nowMonth);
      setSelectedMonth((prev) =>
        monthFilterTouchedRef.current ? prev || nowMonth : nowMonth,
      );
      setIncomes(sorted);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load income");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;

    fetchIncomesList()
      .then((sorted) => {
        if (cancelled) return;
        const now = new Date();
        const nowMonth = toMonthKeyFromDate(now);
        setCurrentMonthKey(nowMonth);
        setSelectedMonth((prev) =>
          monthFilterTouchedRef.current ? prev || nowMonth : nowMonth,
        );
        setIncomes(sorted);
        setDateInput((prev) => prev || getTodayIsoDate(now));
        setError(null);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const now = new Date();
        const nowMonth = toMonthKeyFromDate(now);
        setCurrentMonthKey(nowMonth);
        setSelectedMonth((prev) =>
          monthFilterTouchedRef.current ? prev || nowMonth : nowMonth,
        );
        setDateInput((prev) => prev || getTodayIsoDate(now));
        setError(err instanceof Error ? err.message : "Failed to load income");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const handleSelectMonth = (monthKey: string) => {
    monthFilterTouchedRef.current = true;
    setSelectedMonth(monthKey);
    setAccountFilter("all");
    setPage(1);
    setConfirmDeleteId(null);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const amount = Number(amountInput);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateInput.trim())) {
      setFormError("Date must be YYYY-MM-DD.");
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      setFormError("Income amount must be greater than 0.");
      return;
    }

    setSaving(true);
    try {
      const url = editingEntry
        ? `/api/income/${encodeURIComponent(editingEntry.id)}`
        : "/api/income";
      const method = editingEntry ? "PUT" : "POST";

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          date: dateInput.trim(),
          amount,
          currency: currencyInput.trim().toUpperCase() || "AED",
          accountType,
          source: sourceInput.trim(),
          note: noteInput.trim(),
        }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        throw new Error(body.error ?? "Failed to save income");
      }

      const savedMonth = dateInput.trim().slice(0, 7);
      closeModal();
      resetToAddForm();
      if (
        selectedMonth &&
        selectedMonth !== "all" &&
        savedMonth &&
        savedMonth !== selectedMonth
      ) {
        monthFilterTouchedRef.current = true;
        setSelectedMonth(savedMonth);
      }
      setPage(1);
      await loadIncomes();
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : "Failed to save income",
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (entry: IncomeEntry) => {
    setDeletingId(entry.id);
    setError(null);
    try {
      const res = await fetch(`/api/income/${encodeURIComponent(entry.id)}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error ?? "Failed to delete income");
      }
      setIncomes((prev) => prev.filter((item) => item.id !== entry.id));
      setConfirmDeleteId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete income");
    } finally {
      setDeletingId(null);
    }
  };

  const monthButtons = useMemo(() => {
    if (!currentMonthKey) return [];
    return [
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
  }, [currentMonthKey, previousMonthKey, nextMonthKey]);

  const activeMonth = selectedMonth || currentMonthKey;

  return (
    <>
      <section className="mx-auto w-full max-w-6xl space-y-5 pb-12">
        <div className="w-full rounded-3xl border border-slate-200 bg-white shadow-xl">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 px-6 py-5">
            <div>
              <h1 className="text-lg font-semibold text-slate-900">Income</h1>
              <p className="mt-0.5 text-sm text-slate-600">
                Total: {totals.total.toFixed(2)} {primaryCurrency} · Bank{" "}
                {totals.bank.toFixed(2)} {primaryCurrency} · Cash{" "}
                {totals.cash.toFixed(2)} {primaryCurrency} (
                {filteredIncomes.length} items)
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div
                role="group"
                aria-label="Month filter"
                className="inline-flex flex-wrap rounded-full border border-slate-200 bg-slate-50 p-0.5"
              >
                {monthButtons.map((btn) => {
                  const isActive = activeMonth === btn.key;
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
                  aria-pressed={activeMonth === "all"}
                  className={`rounded-full px-3 py-1.5 text-xs font-medium transition-colors ${
                    activeMonth === "all"
                      ? "bg-slate-900 text-white"
                      : "text-slate-700 hover:bg-white"
                  }`}
                >
                  All
                </button>
              </div>

              <button
                type="button"
                onClick={() => void loadIncomes()}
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
                + Add Income
              </button>
            </div>
          </div>

          <div className="space-y-4 p-6">
            <div className="flex flex-wrap items-center gap-3">
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setPage(1);
                }}
                placeholder="Search income..."
                className="min-w-56 flex-1 rounded-full border border-slate-200 bg-white px-4 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#4b918d] focus:outline-none sm:max-w-xs"
              />

              <div className="inline-flex flex-wrap items-center gap-1 rounded-full border border-slate-200 bg-slate-100/90 p-1">
                {(
                  [
                    { key: "all", label: "All Accounts" },
                    { key: "Bank", label: "Bank Account" },
                    { key: "Cash", label: "Cash in Hand" },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => {
                      setAccountFilter(tab.key);
                      setPage(1);
                    }}
                    className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                      accountFilter === tab.key
                        ? "bg-white text-slate-900 shadow-xs"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {error && (
              <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                {error}
              </div>
            )}

            {loading && incomes.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-500">
                Loading income entries...
              </div>
            ) : filteredIncomes.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-8 text-center text-sm text-slate-500">
                No income entries found for{" "}
                {activeMonth === "all" || !activeMonth
                  ? "any month"
                  : formatMonthLabel(activeMonth)}
                .
              </div>
            ) : (
              <>
                <div className="overflow-x-auto rounded-2xl border border-slate-200">
                  <table className="min-w-full text-left text-sm">
                    <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      <tr>
                        <th className="px-4 py-3 font-medium">Source</th>
                        <th className="px-4 py-3 font-medium">Account</th>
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
                      {paginatedIncomes.map((entry, index) => {
                        const isMostRecent = safePage === 1 && index === 0;
                        const isConfirming = confirmDeleteId === entry.id;
                        const isDeleting = deletingId === entry.id;
                        const rowBg = isMostRecent
                          ? "bg-amber-50/70 hover:bg-amber-50"
                          : index % 2 === 1
                            ? "bg-slate-100/80 hover:bg-slate-200/70"
                            : "bg-white hover:bg-slate-50";

                        return (
                          <tr key={entry.id} className={rowBg}>
                            <td className="px-4 py-3 text-slate-900">
                              <div className="flex items-center gap-1.5">
                                <span className="font-medium">
                                  {entry.source || entry.note || "Income"}
                                </span>
                                {isMostRecent && (
                                  <span className="rounded-full bg-slate-900 px-2 py-0.5 text-[10px] font-medium text-white">
                                    Latest
                                  </span>
                                )}
                              </div>
                              {entry.note && entry.source && (
                                <div className="text-xs text-slate-500">
                                  {entry.note}
                                </div>
                              )}
                            </td>
                            <td className="px-4 py-3 text-slate-600">
                              {entry.accountType === "Cash"
                                ? "Cash in Hand"
                                : "Bank Account"}
                            </td>
                            <td className="whitespace-nowrap px-4 py-3 text-slate-600">
                              {entry.date || "—"}
                            </td>
                            <td className="whitespace-nowrap px-4 py-3 text-right font-medium text-slate-900">
                              {(
                                entry.currency || primaryCurrency
                              ).toUpperCase()}{" "}
                              {Number(entry.amount || 0).toFixed(2)}
                            </td>
                            <td className="whitespace-nowrap px-4 py-3 text-right">
                              {isConfirming ? (
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    disabled={isDeleting}
                                    onClick={() => void handleDelete(entry)}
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
                                    onClick={() => startEdit(entry)}
                                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:border-[#4b918d] hover:text-[#3e7b77]"
                                  >
                                    <PencilIcon />
                                    <span className="hidden sm:inline">
                                      Edit
                                    </span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(entry.id)}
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
                    {Math.min(safePage * PAGE_SIZE, filteredIncomes.length)} of{" "}
                    {filteredIncomes.length}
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
            className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-3xl border border-slate-200 bg-white p-6 shadow-xl sm:p-8"
          >
            <div className="mb-5 flex items-center justify-between">
              <h2 className="text-lg font-semibold text-slate-900">
                {editingEntry ? "Edit Income" : "Add Monthly Income"}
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

            <form onSubmit={(e) => void handleSave(e)} className="space-y-4">
              {formError && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-700">
                    Date
                  </label>
                  <input
                    type="date"
                    required
                    value={dateInput}
                    onChange={(e) => setDateInput(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:border-[#4b918d] focus:outline-none"
                  />
                </div>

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
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:border-[#4b918d] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-700">
                    Currency
                  </label>
                  <input
                    type="text"
                    maxLength={4}
                    aria-label="Currency"
                    value={currencyInput}
                    onChange={(e) =>
                      setCurrencyInput(e.target.value.toUpperCase())
                    }
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-center text-xs font-semibold focus:border-[#4b918d] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-700">
                    Received In
                  </label>
                  <select
                    value={accountType}
                    onChange={(e) =>
                      setAccountType(
                        e.target.value === "Cash" ? "Cash" : "Bank",
                      )
                    }
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:border-[#4b918d] focus:outline-none"
                  >
                    <option value="Bank">Bank Account</option>
                    <option value="Cash">Cash in Hand</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-700">
                    Source (optional)
                  </label>
                  <input
                    type="text"
                    value={sourceInput}
                    onChange={(e) => setSourceInput(e.target.value)}
                    placeholder="Salary, Bonus..."
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:border-[#4b918d] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-700">
                    Note (optional)
                  </label>
                  <input
                    type="text"
                    value={noteInput}
                    onChange={(e) => setNoteInput(e.target.value)}
                    placeholder="December salary"
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:border-[#4b918d] focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2">
                {editingEntry ? (
                  <button
                    type="button"
                    onClick={resetToAddForm}
                    className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={closeModal}
                    className="rounded-xl px-4 py-2.5 text-sm font-medium text-slate-600 hover:bg-slate-100"
                  >
                    Close
                  </button>
                )}
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-xl bg-[#4b918d] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#3e7b77] disabled:opacity-60"
                >
                  {saving
                    ? "Saving..."
                    : editingEntry
                      ? "Update Income"
                      : "Save Income"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
