import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { accessConfig } from "./config.mjs";
import { database } from "./database";

export const deviceLifetime = 400 * 86400;
export const adminLifetime = 8 * 3600;
export const tokenPattern = /^[a-zA-Z0-9_-]{43}$/;
export const newToken = () => randomBytes(32).toString("base64url");
export const digest = (value: string) => createHash("sha256").update(value).digest("hex");

export function cookieName(role: "staff" | "admin" | "browser") {
  return (accessConfig().secure ? "__Host-" : "") + "guide-" + role;
}

export function cookie(headers: Headers, role: "staff" | "admin" | "browser") {
  const name = cookieName(role) + "=";
  const cookies = (headers.get("cookie") ?? "").split(";").map(part => part.trim())
    .filter(part => part.startsWith(name));
  const value = cookies.length === 1 ? cookies[0].slice(name.length) : "";
  return tokenPattern.test(value) ? value : "";
}

export function sessionCookie(role: "staff" | "admin" | "browser", token: string) {
  const maxAge = !token ? 0 : role === "staff" ? deviceLifetime : adminLifetime;
  return cookieName(role) + "=" + token + "; Path=/; HttpOnly; SameSite=Lax; Max-Age=" + maxAge
    + (accessConfig().secure ? "; Secure" : "");
}

// Rotating the environment password invalidates every existing admin session.
export function adminHash(token: string) {
  return createHmac("sha256", accessConfig().password).update(token).digest("hex");
}

export async function adminSession(headers: Headers) {
  const token = cookie(headers, "admin");
  if (!token) return false;
  const result = await database().query(
    "SELECT 1 FROM guide_admin_sessions WHERE token_hash = $1 AND expires_at > now()", [adminHash(token)]);
  return result.rowCount === 1;
}

export async function login(password: string, headers: Headers) {
  const db = database();
  const browser = cookie(headers, "browser");
  if (!browser) return "";
  const source = digest(browser);
  const matches = timingSafeEqual(Buffer.from(digest(password)), Buffer.from(digest(accessConfig().password)));
  const attempt = await db.query(`
    WITH limits AS (
      INSERT INTO guide_login_limits(bucket, source, attempts)
      SELECT date_bin('15 minutes', now(), '2000-01-01'::timestamptz), key, $2
      FROM unnest(ARRAY['all', $1]) AS key
      ON CONFLICT (bucket, source) DO UPDATE SET attempts = guide_login_limits.attempts + $2
      RETURNING attempts, source
    )
    SELECT 1 FROM limits WHERE attempts >= CASE WHEN source = 'all' THEN 60 ELSE 8 END`,
  [source, matches ? 0 : 1]);
  if (attempt.rowCount) return "limited";
  if (!matches) return "";
  const token = newToken();
  await db.query("DELETE FROM guide_admin_sessions WHERE expires_at <= now()");
  await db.query("DELETE FROM guide_login_limits WHERE bucket < now() - interval '1 day'");
  await db.query("INSERT INTO guide_admin_sessions(token_hash) VALUES ($1)", [adminHash(token)]);
  return token;
}

export async function staffSession(headers: Headers, renew = false) {
  const token = cookie(headers, "staff");
  if (!token) return null;
  const params = [digest(token)];
  const result = await database().query<{ refresh: boolean }>(`
    SELECT d.last_seen <= now() - interval '1 day' AS refresh
    FROM guide_devices d JOIN guide_invites i ON d.invite_id = i.id
    JOIN guide_staff s ON i.staff_id = s.id
    WHERE d.token_hash = $1 AND d.revoked_at IS NULL AND d.expires_at > now()
      AND s.active AND i.revoked_at IS NULL AND i.used_at IS NOT NULL`, params);
  if (!result.rowCount) return null;
  if (renew && result.rows[0].refresh) {
    const updated = await database().query(`
      UPDATE guide_devices SET last_seen = now(), expires_at = now() + interval '400 days'
      WHERE token_hash = $1 AND revoked_at IS NULL AND expires_at > now()`, params);
    if (!updated.rowCount) return null;
    return { refreshed: sessionCookie("staff", token) };
  }
  return { refreshed: null };
}

export async function staffDenied(request: Request) {
  try {
    const origin = request.headers.get("origin");
    const site = request.headers.get("sec-fetch-site");
    if (origin === accessConfig().origin && (!site || site === "same-origin") && await staffSession(request.headers)) return null;
    return Response.json({ error: "この端末の登録を確認してください。" }, { status: 403 });
  } catch {
    return Response.json({ error: "登録状況を確認できません。時間をおいてお試しください。" }, { status: 503 });
  }
}
