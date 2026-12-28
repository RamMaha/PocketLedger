export function sanitizeNextPath(raw: string | null | undefined): string {
  if (!raw) return "/";
  // if (!raw.startsWith("/") || raw.startsWith("//")) return "/expenses";
  if (raw === "/login" || raw.startsWith("/login?")) return "/";
  return raw;
}
