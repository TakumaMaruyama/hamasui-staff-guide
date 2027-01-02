import { accessConfig } from "@/src/lib/access/config.mjs";
import { InvalidAction, StaffChanged, manage, register } from "@/src/lib/access/accounts";
import { adminSession, login, sessionCookie, staffSession } from "@/src/lib/access/session";

export const dynamic = "force-dynamic";

function respond(body: object, status = 200, cookie?: string) {
  const headers = new Headers({ "Cache-Control": "private, no-store" });
  if (cookie) headers.append("Set-Cookie", cookie);
  return Response.json(body, { status, headers });
}

async function readInput(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) throw new InvalidAction();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let total = 0;
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > 4096) {
      await reader.cancel();
      throw new InvalidAction();
    }
    text += decoder.decode(value, { stream: true });
  }
  const input = JSON.parse(text + decoder.decode());
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new InvalidAction();
  return input;
}

export async function HEAD(request: Request) {
  try {
    return new Response(null, { status: await staffSession(request.headers) ? 204 : 403 });
  } catch {
    return new Response(null, { status: 503 });
  }
}

export async function POST(request: Request) {
  try {
    const { origin } = accessConfig();
    const site = request.headers.get("sec-fetch-site");
    if (request.headers.get("origin") !== origin || (site && site !== "same-origin")
      || request.headers.get("content-type")?.split(";")[0] !== "application/json") {
      return respond({ error: "送信元を確認できません。" }, 403);
    }
    const input = await readInput(request);
    if (input.action === "login") {
      if (typeof input.password !== "string" || Buffer.byteLength(input.password) > 512) throw new InvalidAction();
      const token = await login(input.password, request.headers);
      if (token === "limited") return respond({ error: "試行回数が上限に達しました。15分後にお試しください。" }, 429);
      if (!token) return respond({ error: "管理用パスワードを確認してください。" }, 403);
      return respond({ ok: true }, 200, sessionCookie("admin", token));
    }
    if (input.action === "register") {
      if (typeof input.token !== "string") throw new InvalidAction();
      const device = await register(input.token, request.headers);
      return respond({ ok: true }, 200, sessionCookie("staff", device));
    }
    if (!await adminSession(request.headers)) return respond({ error: "管理画面に再ログインしてください。" }, 403);
    const result = await manage(request.headers, input);
    if (input.action === "logout") return respond({ ok: true }, 200, sessionCookie("admin", ""));
    return respond({ ok: true, ...result });
  } catch (error) {
    if (error instanceof StaffChanged) {
      return respond({ error: "スタッフの情報が変わりました。画面を開き直して対象者を確認してください。" }, 409);
    }
    if (error instanceof InvalidAction || error instanceof SyntaxError || error instanceof TypeError) {
      return respond({ error: "入力内容や登録状況を確認してください。リンクは発行から7日間、1回だけ使えます。" }, 400);
    }
    return respond({ error: "登録状況を確認できません。時間をおいてお試しください。" }, 503);
  }
}
