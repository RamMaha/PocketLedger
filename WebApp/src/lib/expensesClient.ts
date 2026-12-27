import type { ExpenseRecord } from "@/lib/sheetsExpenses";

export type ExpensesResponse = {
  rev: string;
  count: number;
  totalCount: number;
  items: ExpenseRecord[];
};

export type FetchExpensesResult =
  | {
      status: "ok";
      data: ExpensesResponse;
      etag: string | null;
      fromCache: false;
    }
  | {
      status: "not_modified";
      data: ExpensesResponse;
      etag: string | null;
      fromCache: true;
    }
  | { status: "unauthorized" };

type EtagCacheEntry = {
  etag: string;
  data: ExpensesResponse;
  updatedAtMs: number;
};

// Module-scoped in-memory cache (per browser tab / SSR worker instance)
const etagCache = new Map<string, EtagCacheEntry>();
const inFlightRequests = new Map<string, Promise<FetchExpensesResult>>();

function buildRequestUrl(filters?: {
  category?: string;
  month?: string;
}): string {
  const params = new URLSearchParams();
  if (filters?.category && filters.category !== "all") {
    params.set("category", filters.category);
  }
  if (filters?.month) {
    params.set("month", filters.month);
  }
  const qs = params.toString();
  return qs ? `/api/expenses?${qs}` : "/api/expenses";
}

function applyClientFilters(
  data: ExpensesResponse,
  filters?: { category?: string; month?: string },
): ExpensesResponse {
  const category = filters?.category?.trim();
  const month = filters?.month?.trim();

  if ((!category || category === "all") && !month) {
    return data;
  }

  const items = data.items.filter((item) => {
    if (category && category !== "all" && item.category !== category)
      return false;
    if (month && !item.date.startsWith(month)) return false;
    return true;
  });

  return {
    ...data,
    count: items.length,
    items,
  };
}

export function clearExpensesEtagCache(cacheKey = "default"): void {
  etagCache.delete(cacheKey);
}

export async function fetchExpensesWithEtag(opts?: {
  cacheKey?: string;
  filters?: { category?: string; month?: string };
  forceRefresh?: boolean;
  signal?: AbortSignal;
}): Promise<FetchExpensesResult> {
  const cacheKey = opts?.cacheKey ?? "default";
  const filters = opts?.filters;
  const inflightKey = `${cacheKey}:${filters?.category ?? "all"}:${filters?.month ?? ""}:${
    opts?.forceRefresh ? "force" : "normal"
  }`;

  const existing = inFlightRequests.get(inflightKey);
  if (existing) return existing;

  const promise = (async (): Promise<FetchExpensesResult> => {
    const cached = etagCache.get(cacheKey);
    const headers = new Headers();

    if (!opts?.forceRefresh && cached?.etag) {
      headers.set("If-None-Match", cached.etag);
    }

    // Fetch unfiltered canonical list so ETag stays consistent across UI filters
    const res = await fetch("/api/expenses", {
      method: "GET",
      headers,
      credentials: "include",
      cache: "no-store",
      signal: opts?.signal,
    });

    if (res.status === 401) {
      etagCache.delete(cacheKey);
      return { status: "unauthorized" };
    }

    const responseEtag = res.headers.get("etag");

    if (res.status === 304 && cached) {
      if (responseEtag) {
        etagCache.set(cacheKey, {
          ...cached,
          etag: responseEtag,
          updatedAtMs: Date.now(),
        });
      }
      return {
        status: "not_modified",
        data: applyClientFilters(cached.data, filters),
        etag: responseEtag ?? cached.etag,
        fromCache: true,
      };
    }

    if (!res.ok) {
      const errBody = await res.json().catch(() => ({}));
      throw new Error(
        errBody.error ?? `Failed to load expenses (${res.status})`,
      );
    }

    const data = (await res.json()) as ExpensesResponse;
    if (responseEtag) {
      etagCache.set(cacheKey, {
        etag: responseEtag,
        data,
        updatedAtMs: Date.now(),
      });
    }

    // If caller also passed query params in URL for observability, keep helper aligned
    void buildRequestUrl(filters);

    return {
      status: "ok",
      data: applyClientFilters(data, filters),
      etag: responseEtag,
      fromCache: false,
    };
  })().finally(() => {
    inFlightRequests.delete(inflightKey);
  });

  inFlightRequests.set(inflightKey, promise);
  return promise;
}
