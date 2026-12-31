import { connection } from "next/server";
import { redirect } from "next/navigation";
import { AccessManager } from "@/components/AccessManager";
import { checkServerSession } from "@/lib/sessionGuard";
import { resolveLedgerAccess } from "@/lib/sheetsPermissions";

export const instant = false;

export default async function AccessSettingsPage() {
  await connection();
  const check = await checkServerSession();
  if (check.status !== "authenticated") {
    redirect("/login?next=/settings/access");
  }

  const access = await resolveLedgerAccess(check.session);
  if (!access.canManageMembers) {
    redirect("/expenses");
  }

  return (
    <main className="min-h-screen bg-slate-50/70 px-4 py-8 sm:px-6">
      <AccessManager />
    </main>
  );
}
