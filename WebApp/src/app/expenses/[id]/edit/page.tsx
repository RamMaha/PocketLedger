import { notFound, redirect } from "next/navigation";
import { ExpenseFormCard } from "@/components/ExpenseFormCard";
import { checkServerSession } from "@/lib/sessionGuard";
import {
  createServiceAccountSheetsClient,
  rowToExpense,
} from "@/lib/sheetsExpenses";

export const instant = false;

export default async function EditExpensePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const check = await checkServerSession();

  if (check.status !== "authenticated") {
    redirect(`/login?next=${encodeURIComponent(`/expenses/${id}/edit`)}`);
  }

  const spreadsheetId = process.env.GOOGLE_SHEET_ID;
  if (!spreadsheetId) {
    throw new Error("GOOGLE_SHEET_ID is missing");
  }

  const sheets = createServiceAccountSheetsClient();
  const rowsRes = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: "expenses!A2:P", // A-P columns for expenses data
  });

  const rows = (rowsRes.data.values ?? []) as string[][];
  const expense = rows
    .filter((r) => r.length > 0 && r[0])
    .map(rowToExpense)
    .find(
      (item) =>
        item.id === id &&
        item.userId === check.session.userId &&
        !item.deletedAt,
    );

  if (!expense) {
    notFound();
  }

  return (
    <main className="min-h-[calc(100vh-3.5rem)] w-full bg-slate-100 px-4 py-8 sm:px-6">
      <ExpenseFormCard
        mode="edit"
        initialValues={{
          id: expense.id,
          amount: expense.amount,
          currency: expense.currency ?? "AED",
          category: expense.category,
          date: expense.date,
          merchant: expense.merchant,
          paymentMethod: expense.paymentMethod,
          note: expense.note,
          updatedAt: expense.updatedAt,
          receiptFileId: expense.receiptFileId,
          receiptMimeType: expense.receiptMimeType,
          receiptName: expense.receiptName,
        }}
        redirectAfterSave="/expenses"
      />
    </main>
  );
}
