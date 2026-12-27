"use client";

import type { computeLedgerSummary } from "@/lib/ledgerSummary";

type SummaryData = ReturnType<typeof computeLedgerSummary>;

export function LedgerSummaryCard({
  summary,
  currency = "AED",
  onOpenOpeningModal,
  onOpenIncomeModal,
}: {
  summary: SummaryData;
  currency?: string;
  onOpenOpeningModal: () => void;
  onOpenIncomeModal: () => void;
}) {
  const fmt = (n: number) => `${currency} ${n.toFixed(2)}`;

  const methodRows = [
    "Cash",
    "Card",
    "Account Transfer",
    "UPI",
    "Apple Pay / Wallet",
  ];

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
      {/* Left: Excel-style Ledger Summary */}
      <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-slate-900">
            Ledger Summary
          </h2>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onOpenOpeningModal}
              className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Opening Balance
            </button>
            <button
              type="button"
              onClick={onOpenIncomeModal}
              className="rounded-xl bg-[#4b918d] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#3e7b77]"
            >
              + Add Income
            </button>
          </div>
        </div>

        <dl className="divide-y divide-slate-100 text-sm">
          <div className="flex justify-between py-2">
            <dt className="font-medium text-slate-700">Ledger Opening Date</dt>
            <dd className="font-semibold text-slate-900">
              {summary.openingDate}
            </dd>
          </div>
          <div className="flex justify-between py-2">
            <dt className="text-slate-600">Cash in Hand Opening Balance</dt>
            <dd className="font-medium text-slate-900">
              {fmt(summary.cashOpening)}
            </dd>
          </div>
          <div className="flex justify-between py-2">
            <dt className="text-slate-600">Cash in Account Opening Balance</dt>
            <dd className="font-medium text-slate-900">
              {fmt(summary.bankOpening)}
            </dd>
          </div>
          <div className="flex justify-between py-2">
            <dt className="text-slate-600">Monthly Income (Cash / Bank)</dt>
            <dd className="font-medium text-emerald-700">
              {fmt(summary.monthlyCashIncome)} /{" "}
              {fmt(summary.monthlyBankIncome)}
            </dd>
          </div>
          <div className="flex justify-between py-2">
            <dt className="text-slate-600">Expense Paid Using Cash</dt>
            <dd className="font-medium text-slate-900">
              {fmt(summary.cashExpense)}
            </dd>
          </div>
          <div className="flex justify-between py-2">
            <dt className="text-slate-600">
              Expense Paid Using Card / Account
            </dt>
            <dd className="font-medium text-slate-900">
              {fmt(summary.bankExpense)}
            </dd>
          </div>
          <div className="flex justify-between py-2.5">
            <dt className="font-semibold text-slate-900">Total Expense</dt>
            <dd className="font-bold text-slate-900">
              {fmt(summary.totalExpense)}
            </dd>
          </div>
          <div className="flex justify-between py-2.5 bg-amber-50/60 px-2 rounded-lg">
            <dt className="font-semibold text-slate-900">Cash in Hand Now</dt>
            <dd className="font-bold text-slate-900">
              {fmt(summary.cashInHandNow)}
            </dd>
          </div>
          <div className="flex justify-between py-2.5 bg-teal-50/60 px-2 rounded-lg mt-1">
            <dt className="font-semibold text-slate-900">
              Cash in Account Now
            </dt>
            <dd className="font-bold text-[#2f605d]">
              {fmt(summary.cashInAccountNow)}
            </dd>
          </div>
        </dl>
      </div>

      {/* Right: Payment Method Breakdown (Selected Period) */}
      <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="mb-1 text-base font-semibold text-slate-900">
          Cost by Payment Method
        </h2>
        <p className="mb-4 text-xs text-slate-500">
          Bank bucket combines Card, Account Transfer, UPI, and Apple Pay /
          Wallet.
        </p>

        <div className="space-y-2.5 text-sm">
          {methodRows.map((method) => (
            <div
              key={method}
              className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50/60 px-4 py-2.5"
            >
              <span className="font-medium text-slate-700">{method}</span>
              <span className="font-semibold text-slate-900">
                {fmt(summary.periodByMethod[method] ?? 0)}
              </span>
            </div>
          ))}
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3 pt-2">
          <div className="rounded-2xl border border-amber-200/70 bg-amber-50/60 p-3.5">
            <div className="text-xs text-slate-600">Remaining in Hand</div>
            <div className="mt-1 text-base font-bold text-slate-900">
              {fmt(summary.cashInHandNow)}
            </div>
          </div>
          <div className="rounded-2xl border border-teal-200/70 bg-teal-50/60 p-3.5">
            <div className="text-xs text-slate-600">Remaining in Bank</div>
            <div className="mt-1 text-base font-bold text-[#2f605d]">
              {fmt(summary.cashInAccountNow)}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
