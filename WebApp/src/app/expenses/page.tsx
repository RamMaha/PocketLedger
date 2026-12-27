import { redirect } from "next/navigation";
import { ExpensesManager } from "@/components/ExpensesManager";
import { checkServerSession } from "@/lib/sessionGuard";

export const instant = false;

export default async function ExpensesPage() {
  const check = await checkServerSession();

  if (check.status !== "authenticated") {
    redirect("/login?next=/");
  }

  return (
    <main className="min-h-screen bg-slate-50/70 px-4 py-8 sm:px-6">
      <ExpensesManager />
    </main>
  );
}
