"use client";

import { useCallback, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { clearExpensesEtagCache } from "@/lib/expensesClient";

export type ExpenseFormInitialValues = {
  id?: string;
  amount?: number | string;
  currency?: string;
  category?: string;
  date?: string; // YYYY-MM-DD
  merchant?: string;
  paymentMethod?: string;
  note?: string;
  updatedAt?: string;
  receiptFileId?: string;
  receiptMimeType?: string;
  receiptName?: string;
};

type ExpenseFormCardProps = {
  mode?: "create" | "edit";
  initialValues?: ExpenseFormInitialValues;
  categories?: string[];
  onCancel?: () => void;
  onSuccess?: (savedItem?: ExpenseFormInitialValues) => void;
  redirectAfterSave?: string;
};

const DEFAULT_CATEGORIES = [
  "Food Expenses",
  "Rent Expenses",
  "Transport",
  "Utilities",
  "Mobile Recharge",
  "Groceries",
  "Healthcare",
  "Shopping",
];

const PAYMENT_METHODS = [
  "Account Transfer",
  "Card",
  "Cash",
  "Apple Pay / Wallet",
  "UPI",
];

const ACCEPTED_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
]);

const MAX_RECEIPT_BYTES = 10 * 1024 * 1024; // 10 MB

function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function ExpenseFormCard({
  mode = "create",
  initialValues,
  categories = DEFAULT_CATEGORIES,
  onCancel,
  onSuccess,
  redirectAfterSave = "/expenses",
}: ExpenseFormCardProps) {
  const router = useRouter();
  const categoryListId = useId();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [amount, setAmount] = useState(
    initialValues?.amount !== undefined ? String(initialValues.amount) : "",
  );
  const [currency, setCurrency] = useState(
    (initialValues?.currency ?? "AED").toUpperCase(),
  );
  const [category, setCategory] = useState(initialValues?.category ?? "");
  const [date, setDate] = useState(initialValues?.date || getTodayIsoDate());
  const [merchant, setMerchant] = useState(initialValues?.merchant ?? "");
  const [paymentMethod, setPaymentMethod] = useState(
    initialValues?.paymentMethod ?? "Account Transfer",
  );
  const [note, setNote] = useState(initialValues?.note ?? "");

  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [statusText, setStatusText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [needsDriveReconnect, setNeedsDriveReconnect] = useState(false);

  const isEdit = mode === "edit" && Boolean(initialValues?.id);

  const validateAndSetFile = useCallback((file: File | null) => {
    if (!file) {
      setReceiptFile(null);
      return;
    }
    if (!ACCEPTED_MIME_TYPES.has(file.type)) {
      setError("Unsupported receipt format. Choose JPG, PNG, WEBP, or PDF.");
      return;
    }
    if (file.size <= 0 || file.size > MAX_RECEIPT_BYTES) {
      setError("Receipt must be 10 MB or smaller.");
      return;
    }
    setError(null);
    setNeedsDriveReconnect(false);
    setReceiptFile(file);
  }, []);

  const handleCancel = useCallback(() => {
    if (onCancel) {
      onCancel();
      return;
    }
    router.push(redirectAfterSave);
  }, [onCancel, redirectAfterSave, router]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNeedsDriveReconnect(false);
    setStatusText(null);

    const numericAmount = Number(amount);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      setError("Please enter a valid amount greater than 0.");
      return;
    }

    const trimmedCategory = category.trim();
    if (!trimmedCategory) {
      setError("Category is required.");
      return;
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      setError("Please select a valid date.");
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        amount: numericAmount,
        currency: currency.trim().toUpperCase() || "AED",
        category: trimmedCategory,
        date,
        merchant: merchant.trim(),
        paymentMethod,
        note: note.trim(),
        ...(isEdit && initialValues?.updatedAt
          ? { baseUpdatedAt: initialValues.updatedAt }
          : {}),
      };

      const endpoint = isEdit
        ? `/api/expenses/${encodeURIComponent(initialValues!.id!)}`
        : "/api/expenses";

      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (!isEdit) {
        headers["Idempotency-Key"] =
          typeof crypto !== "undefined" && "randomUUID" in crypto
            ? crypto.randomUUID()
            : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      }

      setStatusText("Saving expense...");
      const res = await fetch(endpoint, {
        method: isEdit ? "PATCH" : "POST",
        headers,
        credentials: "include",
        body: JSON.stringify(payload),
      });

      if (res.status === 409) {
        setError(
          "This expense was modified elsewhere. Refresh the ledger before saving again.",
        );
        return;
      }

      const body = (await res.json().catch(() => ({}))) as {
        error?: string;
        id?: string;
        item?: ExpenseFormInitialValues;
      };

      if (!res.ok) {
        throw new Error(
          body.error ??
            (isEdit ? "Failed to update expense" : "Failed to add expense"),
        );
      }

      let savedItem: ExpenseFormInitialValues = body.item ?? {
        id: body.id ?? initialValues?.id,
        ...payload,
      };

      const expenseId = savedItem.id ?? initialValues?.id;
      if (receiptFile && expenseId) {
        setStatusText("Uploading receipt to Google Drive...");
        const formData = new FormData();
        formData.append("file", receiptFile);

        const uploadRes = await fetch(
          `/api/expenses/${encodeURIComponent(expenseId)}/receipt`,
          {
            method: "POST",
            credentials: "include",
            body: formData,
          },
        );

        const uploadBody = (await uploadRes.json().catch(() => ({}))) as {
          error?: string;
          needsDriveReconnect?: boolean;
          receiptFileId?: string;
          receiptMimeType?: string;
          receiptName?: string;
          updatedAt?: string;
        };

        if (uploadRes.status === 409 && uploadBody.needsDriveReconnect) {
          setNeedsDriveReconnect(true);
          setError(
            uploadBody.error ??
              "Expense saved, but Google Drive needs permission to upload receipts.",
          );
          return;
        }

        if (!uploadRes.ok) {
          throw new Error(
            uploadBody.error ??
              "Expense saved, but receipt upload failed. Try attaching it from Edit.",
          );
        }

        savedItem = {
          ...savedItem,
          id: expenseId,
          receiptFileId: uploadBody.receiptFileId,
          receiptMimeType: uploadBody.receiptMimeType,
          receiptName: uploadBody.receiptName,
          updatedAt: uploadBody.updatedAt ?? savedItem.updatedAt,
        };
      }

      clearExpensesEtagCache();
      if (onSuccess) {
        onSuccess(savedItem);
      } else {
        router.push(redirectAfterSave);
        router.refresh();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed");
    } finally {
      setSubmitting(false);
      setStatusText(null);
    }
  };

  const pillInputClass =
    "w-full rounded-full border border-slate-200 bg-white px-4 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#4b918d] focus:outline-none focus:ring-2 focus:ring-[#4b918d]/25";

  const existingReceiptName = initialValues?.receiptName;

  return (
    <section className="mx-auto flex w-full max-w-4xl justify-center">
      <div className="w-full rounded-3xl border border-slate-200 bg-white shadow-xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-100 px-6 py-5">
          <h1 className="text-lg font-semibold text-slate-900">
            {isEdit ? "Edit Expense" : "Add Expense"}
          </h1>
          {onCancel && (
            <button
              type="button"
              onClick={handleCancel}
              aria-label="Close"
              className="rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800"
            >
              ✕
            </button>
          )}
        </div>

        {/* Form */}
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-5 p-6">
          {error && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              <span>{error}</span>
              {needsDriveReconnect && (
                <a
                  href={`/api/auth/google/drive?returnTo=${encodeURIComponent(redirectAfterSave)}`}
                  className="rounded-xl bg-[#4b918d] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#3e7b77]"
                >
                  Connect Google Drive
                </a>
              )}
            </div>
          )}

          {/* 2-Column Grid */}
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            {/* Amount */}
            <div>
              <label
                htmlFor="expense-amount"
                className="mb-1.5 block text-xs font-medium text-slate-700"
              >
                Amount
              </label>
              <input
                id="expense-amount"
                type="number"
                step="0.01"
                min="0.01"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0.00"
                className={pillInputClass}
              />
            </div>

            {/* Currency */}
            <div>
              <label
                htmlFor="expense-currency"
                className="mb-1.5 block text-xs font-medium text-slate-700"
              >
                Currency
              </label>
              <input
                id="expense-currency"
                type="text"
                maxLength={4}
                value={currency}
                onChange={(e) => setCurrency(e.target.value.toUpperCase())}
                className={pillInputClass}
              />
            </div>

            {/* Category */}
            <div>
              <label
                htmlFor="expense-category"
                className="mb-1.5 block text-xs font-medium text-slate-700"
              >
                Category
              </label>
              <input
                id="expense-category"
                list={categoryListId}
                required
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="Select or type category"
                className={`${pillInputClass} border-[#8ec2be] ring-2 ring-[#4b918d]/20`}
              />
              <datalist id={categoryListId}>
                {categories.map((cat) => (
                  <option key={cat} value={cat} />
                ))}
              </datalist>
            </div>

            {/* Date */}
            <div>
              <label
                htmlFor="expense-date"
                className="mb-1.5 block text-xs font-medium text-slate-700"
              >
                Date
              </label>
              <input
                id="expense-date"
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className={pillInputClass}
              />
            </div>

            {/* Merchant */}
            <div>
              <label
                htmlFor="expense-merchant"
                className="mb-1.5 block text-xs font-medium text-slate-700"
              >
                Merchant
              </label>
              <input
                id="expense-merchant"
                type="text"
                value={merchant}
                onChange={(e) => setMerchant(e.target.value)}
                placeholder="Optional"
                className={pillInputClass}
              />
            </div>

            {/* Payment Method */}
            <div>
              <label
                htmlFor="expense-payment"
                className="mb-1.5 block text-xs font-medium text-slate-700"
              >
                Payment Method
              </label>
              <select
                id="expense-payment"
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value)}
                className={pillInputClass}
              >
                {PAYMENT_METHODS.map((method) => (
                  <option key={method} value={method}>
                    {method}
                  </option>
                ))}
              </select>
            </div>

            {/* Note (spans both columns) */}
            <div className="md:col-span-2">
              <label
                htmlFor="expense-note"
                className="mb-1.5 block text-xs font-medium text-slate-700"
              >
                Note
              </label>
              <input
                id="expense-note"
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Description of expense"
                className={pillInputClass}
              />
            </div>

            {/* Receipt Upload / Select (spans both columns) */}
            <div className="md:col-span-2">
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <label
                  htmlFor="expense-receipt"
                  className="text-xs font-medium text-slate-700"
                >
                  Receipt (JPG, PNG, WEBP, or PDF · max 10 MB)
                </label>
                {existingReceiptName && !receiptFile && (
                  <span className="truncate text-xs text-[#4b918d]">
                    Attached: {existingReceiptName}
                  </span>
                )}
              </div>

              <input
                ref={fileInputRef}
                id="expense-receipt"
                type="file"
                accept="image/jpeg,image/png,image/webp,application/pdf"
                onChange={(e) =>
                  validateAndSetFile(e.target.files?.[0] ?? null)
                }
                className="sr-only"
              />

              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragging(false);
                  validateAndSetFile(e.dataTransfer.files?.[0] ?? null);
                }}
                className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-dashed px-4 py-3 transition-colors ${
                  isDragging
                    ? "border-[#4b918d] bg-[#4b918d]/10"
                    : "border-slate-300 bg-slate-50/70"
                }`}
              >
                <div className="min-w-0 text-sm">
                  {receiptFile ? (
                    <div className="flex items-center gap-2 text-slate-900">
                      <span className="truncate font-medium">
                        {receiptFile.name}
                      </span>
                      <span className="shrink-0 text-xs text-slate-500">
                        ({formatBytes(receiptFile.size)})
                      </span>
                    </div>
                  ) : (
                    <span className="text-slate-500">
                      Drag &amp; drop a receipt here, or choose a file
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  {receiptFile && (
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => {
                        validateAndSetFile(null);
                        if (fileInputRef.current) {
                          fileInputRef.current.value = "";
                        }
                      }}
                      className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100"
                    >
                      Remove
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => fileInputRef.current?.click()}
                    className="rounded-xl border border-[#4b918d]/40 bg-white px-3.5 py-1.5 text-xs font-semibold text-[#3e7b77] hover:bg-[#4b918d]/10"
                  >
                    {receiptFile || existingReceiptName
                      ? "Replace Receipt"
                      : "Choose Receipt"}
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Footer Actions */}
          <div className="flex items-center justify-between gap-3 pt-2">
            <span className="text-xs text-slate-500">{statusText ?? ""}</span>

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={handleCancel}
                disabled={submitting}
                className="rounded-xl px-4 py-2.5 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 disabled:opacity-50"
              >
                Cancel
              </button>

              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-2 rounded-xl bg-[#4b918d] px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[#3e7b77] disabled:opacity-60"
              >
                <span>✓</span>
                <span>
                  {submitting
                    ? statusText || "Saving..."
                    : isEdit
                      ? "Save Changes"
                      : "Add Expense"}
                </span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </section>
  );
}
