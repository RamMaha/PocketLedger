import { NextRequest, NextResponse } from "next/server";

const ALLOWED_ORIGINS = new Set([
  "http://localhost:8081",
  "http://127.0.0.1:8081",
  "https://pocket-ledger-repo.vercel.app",
]);

export function withCorsHeaders(
  req: NextRequest,
  res: NextResponse,
  extraHeaders?: Record<string, string>,
): NextResponse {
  const origin = req.headers.get("origin");
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    res.headers.set("Access-Control-Allow-Origin", origin);
  }

  // Merge Vary safely without clobbering existing values
  const existingVary = res.headers.get("Vary");
  const varyParts = new Set(
    (existingVary ? existingVary.split(",") : [])
      .map((s) => s.trim())
      .filter(Boolean),
  );
  varyParts.add("Origin");
  res.headers.set("Vary", Array.from(varyParts).join(", "));

  res.headers.set(
    "Access-Control-Allow-Methods",
    "GET,POST,PUT,PATCH,DELETE,OPTIONS",
  );
  res.headers.set(
    "Access-Control-Allow-Headers",
    "Content-Type,Authorization,x-client,If-None-Match",
  );
  res.headers.set("Access-Control-Expose-Headers", "ETag,X-Sheet-Rev");
  res.headers.set("Access-Control-Max-Age", "86400");

  if (extraHeaders) {
    for (const [k, v] of Object.entries(extraHeaders)) {
      res.headers.set(k, v);
    }
  }

  return res;
}

export function corsJson(
  req: NextRequest,
  body: unknown,
  init?: ResponseInit & { headers?: Record<string, string> },
): NextResponse {
  const res = NextResponse.json(body, {
    status: init?.status ?? 200,
    statusText: init?.statusText,
  });
  return withCorsHeaders(req, res, init?.headers);
}

export function corsEmpty(
  req: NextRequest,
  init?: ResponseInit & { headers?: Record<string, string> },
): NextResponse {
  const res = new NextResponse(null, {
    status: init?.status ?? 204,
    statusText: init?.statusText,
  });
  return withCorsHeaders(req, res, init?.headers);
}

export function handleCorsOptions(req: NextRequest): NextResponse {
  return corsEmpty(req, { status: 204 });
}
