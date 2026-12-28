import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { Dashboard } from "@/components/Dashboard";
import { getAuthSessionFromCache, SESSION_COOKIE_NAME } from "@/lib/authCache";

export const instant = false;

export default async function HomePage() {
  const cookieStore = await cookies();
  const sid = cookieStore.get(SESSION_COOKIE_NAME)?.value;

  if (sid) {
    const session = await getAuthSessionFromCache(sid);
    if (session) {
      return (
        <Dashboard
          userEmail={session.email}
          userName={session.name}
          expensesHref="/expenses"
        />
      );
    }
  }

  redirect("/login?next=/");
}
