"use client";

import { useCallback, useEffect, useState } from "react";

type Member = {
  ownerUserId: string;
  memberEmail: string;
  role: "editor" | "viewer";
  addedBy: string;
  createdAt: string;
  updatedAt: string;
};

async function fetchMembersList(): Promise<Member[]> {
  const res = await fetch("/api/permissions", {
    cache: "no-store",
    credentials: "include",
  });
  const body = (await res.json().catch(() => ({}))) as {
    members?: Member[];
    error?: string;
  };
  if (!res.ok) throw new Error(body.error ?? "Failed to load members");
  return body.members ?? [];
}

export function AccessManager() {
  const [members, setMembers] = useState<Member[]>([]);
  const [loading, setLoading] = useState(true);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"editor" | "viewer">("viewer");
  const [saving, setSaving] = useState(false);
  const [removingEmail, setRemovingEmail] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadMembers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await fetchMembersList();
      setMembers(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load members");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;

    fetchMembersList()
      .then((list) => {
        if (cancelled) return;
        setMembers(list);
        setError(null);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : "Failed to load members");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/permissions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ email: email.trim(), role }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(body.error ?? "Failed to save member");
      setEmail("");
      setRole("viewer");
      await loadMembers();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save member");
    } finally {
      setSaving(false);
    }
  };

  const handleChangeRole = async (
    memberEmail: string,
    nextRole: "editor" | "viewer",
  ) => {
    setError(null);
    try {
      const res = await fetch("/api/permissions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ email: memberEmail, role: nextRole }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(body.error ?? "Failed to update role");
      await loadMembers();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update role");
    }
  };

  const handleRemove = async (memberEmail: string) => {
    setRemovingEmail(memberEmail);
    setError(null);
    try {
      const res = await fetch(
        `/api/permissions?email=${encodeURIComponent(memberEmail)}`,
        {
          method: "DELETE",
          credentials: "include",
        },
      );
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(body.error ?? "Failed to remove member");
      setMembers((prev) => prev.filter((m) => m.memberEmail !== memberEmail));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to remove member");
    } finally {
      setRemovingEmail(null);
    }
  };

  return (
    <section className="mx-auto w-full max-w-3xl space-y-6">
      <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-xl">
        <h1 className="text-lg font-semibold text-slate-900">Shared Access</h1>
        <p className="mt-1 text-sm text-slate-600">
          Add secondary Google accounts with <strong>Viewer</strong> (read-only)
          or <strong>Editor</strong> (add/edit/delete) access to your ledger.
        </p>

        {error && (
          <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">
            {error}
          </div>
        )}

        <form
          onSubmit={(e) => void handleSave(e)}
          className="mt-5 flex flex-wrap items-end gap-3"
        >
          <div className="min-w-60 flex-1">
            <label
              htmlFor="member-email"
              className="mb-1.5 block text-xs font-medium text-slate-700"
            >
              Google Email
            </label>
            <input
              id="member-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@gmail.com"
              className="w-full rounded-xl border border-slate-200 px-4 py-2 text-sm focus:border-[#4b918d] focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="member-role"
              className="mb-1.5 block text-xs font-medium text-slate-700"
            >
              Permission
            </label>
            <select
              id="member-role"
              value={role}
              onChange={(e) =>
                setRole(e.target.value === "editor" ? "editor" : "viewer")
              }
              className="rounded-xl border border-slate-200 px-4 py-2 text-sm focus:border-[#4b918d] focus:outline-none"
            >
              <option value="viewer">Viewer (Read-only)</option>
              <option value="editor">Editor (Can add/edit/delete)</option>
            </select>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="rounded-xl bg-[#4b918d] px-4 py-2 text-sm font-semibold text-white hover:bg-[#3e7b77] disabled:opacity-60"
          >
            {saving ? "Saving..." : "Add User"}
          </button>
        </form>

        <div className="mt-6 overflow-x-auto rounded-2xl border border-slate-200">
          {loading ? (
            <div className="p-6 text-center text-sm text-slate-500">
              Loading access list...
            </div>
          ) : members.length === 0 ? (
            <div className="p-6 text-center text-sm text-slate-500">
              No secondary accounts added yet.
            </div>
          ) : (
            <table className="min-w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-4 py-3 font-medium">Email</th>
                  <th className="px-4 py-3 font-medium">Permission</th>
                  <th className="px-4 py-3 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {members.map((m) => (
                  <tr key={m.memberEmail}>
                    <td className="px-4 py-3 text-slate-900">
                      {m.memberEmail}
                    </td>
                    <td className="px-4 py-3">
                      <select
                        aria-label={`Role for ${m.memberEmail}`}
                        value={m.role}
                        onChange={(e) =>
                          void handleChangeRole(
                            m.memberEmail,
                            e.target.value === "editor" ? "editor" : "viewer",
                          )
                        }
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700"
                      >
                        <option value="viewer">Viewer</option>
                        <option value="editor">Editor</option>
                      </select>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        disabled={removingEmail === m.memberEmail}
                        onClick={() => void handleRemove(m.memberEmail)}
                        className="rounded-lg border border-red-200 bg-white px-3 py-1 text-xs font-medium text-red-600 hover:bg-red-50 disabled:opacity-50"
                      >
                        {removingEmail === m.memberEmail
                          ? "Removing..."
                          : "Remove"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </section>
  );
}
