import { staffDenied } from "@/src/lib/access/session";
import { sameOrigin } from "@/src/lib/security/origin";
import { BadInput } from "@/src/lib/guide/records";
import { NotAttempted } from "@/src/lib/guide/service";
import { feedbackAvailable, staffFeedback } from "@/src/lib/guide/staff-feedback";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const maxBytes = 16_384;
const recent: number[] = [];

function respond(body: object, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

async function readInput(request: Request) {
  if (!request.body || Number(request.headers.get("content-length")) > maxBytes) throw new BadInput();
  const reader = request.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let length = 0;
  let text = "";
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    length += value.length;
    if (length > maxBytes) {
      await reader.cancel();
      throw new BadInput();
    }
    text += decoder.decode(value, { stream: true });
  }
  const input = JSON.parse(text + decoder.decode());
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new BadInput();
  return input;
}

export async function POST(request: Request) {
  const denied = await staffDenied(request);
  if (denied) return denied;
  if (!sameOrigin(request) || request.headers.get("content-type")?.split(";")[0] !== "application/json") {
    return respond({ error: "送信元を確認できません。" }, 403);
  }
  if (!feedbackAvailable()) return respond({ error: "現在準備中です。", retryable: true }, 503);
  const now = Date.now();
  while (recent.length && recent[0] <= now - 60_000) recent.shift();
  if (recent.length >= 60) return respond({ error: "少し待ってからお試しください。", retryable: true }, 429);
  recent.push(now);

  let input;
  try {
    input = await readInput(request);
  } catch {
    return respond({ error: "入力内容を確認してください。", retryable: true }, 400);
  }
  try {
    const result = await staffFeedback(input);
    return respond(result, "error" in result ? 400 : 200);
  } catch (error) {
    if (error instanceof BadInput) return respond({ error: "入力内容や送信済みの内容を確認してください。" }, 400);
    if (error instanceof NotAttempted) {
      return respond({ error: "保存先に接続できません。時間をおいてお試しください。", retryable: true }, 503);
    }
    return respond({ error: "保存先を確認できません。時間をおいて再確認してください。" }, 503);
  }
}
