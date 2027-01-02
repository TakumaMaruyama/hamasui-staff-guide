import { NextRequest, NextResponse } from "next/server";
import { accessConfig } from "@/src/lib/access/config.mjs";
import { staffSession } from "@/src/lib/access/session";

const cache = "private, no-store, max-age=0, must-revalidate";

function denied(request: NextRequest, unavailable: boolean) {
  const status = unavailable ? 503 : 403;
  const message = unavailable ? "登録状況を確認できません。時間をおいてお試しください。"
    : "この端末は登録されていません。管理者から届いた登録リンクを、この端末で開いてください。";
  const headers = { "Cache-Control": cache, "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex, nofollow" };
  const path = request.nextUrl.pathname;
  if (path.startsWith("/api/") || request.method !== "GET" || request.headers.has("rsc")
    || path.startsWith("/_next/") || path.startsWith("/images/")) {
    return Response.json({ error: message }, { status, headers });
  }
  return new Response(`<!doctype html><html lang="ja"><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <title>端末の登録</title><main style="margin:12vh auto;padding:24px;max-width:28em;font:18px/1.8 sans-serif;color:#0b2742">
    <h1 style="font-size:1.4em">端末の登録</h1><p>${message}</p></main></html>`, {
    // A deployment readiness probe can reach the public registration notice.
    status: !unavailable && path === "/" ? 200 : status,
    headers: { ...headers, "Content-Type": "text/html; charset=utf-8" },
  });
}

export async function proxy(request: NextRequest) {
  try {
    accessConfig();
    const path = request.nextUrl.pathname;
    const accessPage = request.method === "GET" && (path === "/admin" || path === "/register");
    const accessPost = request.method === "POST" && path === "/api/access";
    if (accessPage || accessPost) return NextResponse.next();
    const staff = await staffSession(request.headers, true);
    if (!staff) return denied(request, false);
    const response = NextResponse.next();
    response.headers.set("Cache-Control", cache);
    if (staff.refreshed) response.headers.append("Set-Cookie", staff.refreshed);
    return response;
  } catch {
    return denied(request, true);
  }
}
