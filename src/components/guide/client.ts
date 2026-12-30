export async function send<T>(action: string, data: Record<string, unknown> = {}): Promise<T> {
  if (!navigator.onLine) throw new RateLimited("オフラインです。接続が戻ったら送信してください。");
  const response = await fetch("/api/guide", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...data, action }),
    cache: "no-store",
    signal: AbortSignal.timeout(45_000),
  });
  const result = await response.json();
  if (!response.ok) {
    if (response.status === 429 || result.retryable === true) throw new RateLimited(result.error);
    throw new Error(result.error);
  }
  return result;
}

export class RateLimited extends Error {}

export function errorText(error: unknown) {
  return error instanceof Error && /[ぁ-んァ-ヶ一-龥]/.test(error.message)
    ? error.message : "通信を確認して、もう一度お試しください。";
}

export function browserKey() {
  const key = "hamasui:reaction";
  const value = localStorage.getItem(key) ?? crypto.randomUUID();
  localStorage.setItem(key, value);
  return value;
}
