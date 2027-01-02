import { randomBytes } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET as admin } from "@/app/admin/route";
import { GET as registration } from "@/app/register/route";
import { POST as access } from "@/app/api/access/route";
import { POST as guide } from "@/app/api/guide/route";
import { POST as feedback } from "@/app/api/staff-feedback/route";
import { POST as refresh } from "@/app/api/manuals/refresh/route";
import { proxy } from "@/proxy";
import { schema } from "@/src/lib/access/schema.mjs";
import { adminSession, staffSession } from "@/src/lib/access/session";

vi.mock("@/src/lib/manuals/server", () => ({ loadManualSnapshot: vi.fn() }));

const db = new PGlite();
const origin = "https://staff.example";
const password = randomBytes(24).toString("hex");
const cookie = (response: Response) => response.headers.get("set-cookie")?.split(";")[0] ?? "";

async function query(sql: string, params?: unknown[]) {
  const result = await db.query(sql, params);
  return { ...result, rowCount: result.rows.length || result.affectedRows };
}

vi.mock("@/src/lib/access/database", () => ({
  database: () => ({
    query,
    connect: () => ({ query, release() {} }),
  }),
}));

beforeAll(async () => {
  vi.stubEnv("GUIDE_ORIGIN", origin);
  vi.stubEnv("DATABASE_URL", "postgresql://localhost/test");
  vi.stubEnv("GUIDE_ADMIN_PASSWORD", password);
  await db.exec(schema);
  await db.exec(schema);
}, 20000);

beforeEach(async () => {
  await db.exec("TRUNCATE guide_staff, guide_invites, guide_devices, guide_admin_sessions, guide_login_limits;");
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await db.close();
});

function post(action: string, input: object, session = "", sender = origin) {
  return access(new Request(origin + "/api/access", {
    method: "POST", headers: { origin: sender, "content-type": "application/json", cookie: session },
    body: JSON.stringify({ action, ...input }),
  }));
}

async function login() {
  const browser = cookie(await admin(new Request(origin + "/admin")));
  const response = await post("login", { password }, browser);
  expect(response.status).toBe(200);
  return cookie(response);
}

async function account() {
  const session = await login();
  await post("add", { name: "テストスタッフ" }, session);
  const staff = (await db.query<{ id: string }>("SELECT id FROM guide_staff")).rows[0].id;
  const issue = async () => (await (await post("issue", { staff }, session)).json()).token;
  return { staff, session, issue };
}

describe("スタッフの端末登録と管理", () => {
  it("未登録の画面、RSC、静的ファイル、画像と3つのAPIを拒否する", async () => {
    for (const path of ["/", "/search?q=非公開", "/manual/abc", "/monthly", "/_next/static/chunks/a.js",
      "/images/coaching/course-map.jpg", "/_next/image?url=%2Fimages%2Fcoaching%2Fcourse-map.jpg&w=640&q=75",
      "/api/media/abc/def", "/robots.txt"]) {
      const response = await proxy(new NextRequest(origin + path));
      expect(response.status).toBe(path === "/" ? 200 : 403);
      expect(await response.text()).not.toMatch(/はまスイ|指導のポイント|マニュアル検索|月曜18時/);
      expect(response.headers.get("cache-control")).toContain("no-store");
    }
    expect((await proxy(new NextRequest(origin + "/manual/abc", { headers: { rsc: "1" } }))).status).toBe(403);
    for (const handler of [guide, feedback, refresh]) {
      expect((await handler(new Request(origin, { method: "POST", headers: { origin } }))).status).toBe(403);
    }
    expect((await post("add", { name: "テスト" })).status).toBe(403);
    expect((await post("register", { token: "invalid" }, "", "https://other.example")).status).toBe(403);
  });

  it("管理者はスタッフ権限を持たず、パスワード変更とログアウトで失効する", async () => {
    const session = await login();
    expect(session).toMatch(/^__Host-guide-admin=/);
    expect(await staffSession(new Headers({ cookie: session }))).toBeNull();
    vi.stubEnv("GUIDE_ADMIN_PASSWORD", randomBytes(24).toString("hex"));
    expect(await adminSession(new Headers({ cookie: session }))).toBe(false);
    vi.stubEnv("GUIDE_ADMIN_PASSWORD", password);
    expect((await post("logout", {}, session)).status).toBe(200);
    expect(await adminSession(new Headers({ cookie: session }))).toBe(false);
    expect((await post("add", { name: "テスト" }, session)).status).toBe(403);
  });

  it("誤入力を制限し、別のブラウザの正常なログインは継続できる", async () => {
    const browser = cookie(await admin(new Request(origin + "/admin")));
    for (let i = 0; i < 7; i++) expect((await post("login", { password: "invalid" }, browser)).status).toBe(403);
    expect((await post("login", { password: "invalid" }, browser)).status).toBe(429);
    expect((await post("login", { password }, browser)).status).toBe(429);
    expect(await login()).toContain("guide-admin=");
  });

  it("プレビューでは消費せず、使用済みと期限切れを拒否し、端末ごとに停止する", async () => {
    const { staff, session, issue } = await account();
    const first = await issue();
    const second = await issue();
    const expired = await issue();
    await db.query("UPDATE guide_invites SET expires_at = now() WHERE device_name = '端末3'");
    expect((await post("register", { token: expired })).status).toBe(400);
    expect((await registration().text())).not.toContain(first);
    const registered = await post("register", { token: first });
    const phone = cookie(registered);
    expect(registered.headers.get("set-cookie")).toContain("HttpOnly; SameSite=Lax; Max-Age=34560000; Secure");
    expect((await post("register", { token: first })).status).toBe(400);
    const pc = cookie(await post("register", { token: second }));
    expect((await post("rename", { staff, name: "変更後" }, session)).status).toBe(200);
    expect((await post("rename", { staff, name: "不正" }, phone)).status).toBe(403);
    const data = await db.query<{ id: string; token_hash: string }>("SELECT id, token_hash FROM guide_devices");
    expect(JSON.stringify(data.rows)).not.toContain(phone.split("=")[1]);
    const id = data.rows[0].id;
    await post("disable", { staff, id }, session);
    const statuses = await Promise.all([phone, pc].map(value => staffSession(new Headers({ cookie: value }))));
    expect(statuses.filter(Boolean)).toHaveLength(1);
    const invite = await issue();
    await post("stop", { staff }, session);
    await post("resume", { staff }, session);
    expect(await staffSession(new Headers({ cookie: pc }))).toBeNull();
    expect(await staffSession(new Headers({ cookie: phone }))).toBeNull();
    expect((await post("register", { token: invite })).status).toBe(400);
    expect((await (await post("issue", { staff }, session)).json()).deviceName).toBe("端末5");
  });

  it("再発行と取消で元のリンクを失効させ、最終利用日と有効期間を延長する", async () => {
    const { staff, session, issue } = await account();
    const old = await issue();
    const id = (await db.query<{ id: string }>("SELECT id FROM guide_invites")).rows[0].id;
    const renewed = await (await post("reissue", { staff, id }, session)).json();
    expect(renewed.deviceName).toBe("端末1");
    expect((await post("register", { token: old })).status).toBe(400);
    const device = cookie(await post("register", { token: renewed.token }));
    await db.query("UPDATE guide_devices SET last_seen = now() - interval '10 days', expires_at = now() + interval '2 days'");
    const result = await staffSession(new Headers({ cookie: device }), true);
    expect(result?.refreshed).toContain("Max-Age=34560000");
    const cancelled = await issue();
    const pending = (await db.query<{ id: string }>("SELECT id FROM guide_invites WHERE device_name = '端末2'")).rows[0].id;
    await post("cancel", { staff, id: pending }, session);
    expect((await post("register", { token: cancelled })).status).toBe(400);
    await db.query("UPDATE guide_devices SET expires_at = now()");
    expect(await staffSession(new Headers({ cookie: device }))).toBeNull();
  });

  it("スタッフ別に採番し、旧名称や手入力の番号を維持する", async () => {
    const { staff, session } = await account();
    await post("add", { name: "別のスタッフ" }, session);
    const other = (await db.query<{ id: string }>("SELECT id FROM guide_staff WHERE id <> $1", [staff])).rows[0].id;
    const first = await (await post("issue", { staff, name: "端末99" }, session)).json();
    expect(first.deviceName).toBe("端末1");
    expect(first.staffName).toBe("テストスタッフ");
    expect((await (await post("issue", { staff: other }, session)).json()).deviceName).toBe("端末1");
    await db.query("UPDATE guide_invites SET device_name = 'スマホ' WHERE staff_id = $1", [staff]);
    const legacy = (await db.query<{ id: string }>("SELECT id FROM guide_invites WHERE staff_id = $1", [staff])).rows[0].id;
    const renewed = await (await post("reissue", { staff, id: legacy }, session)).json();
    expect(renewed.deviceName).toBe("スマホ");
    expect((await post("register", { token: renewed.token })).status).toBe(200);
    await db.query("UPDATE guide_invites SET device_name = '端末３' WHERE id = $1", [legacy]);
    const next = await (await post("issue", { staff }, session)).json();
    expect(next.deviceName).toBe("端末4");
    const names = await db.query<{ device_name: string }>("SELECT device_name FROM guide_invites WHERE staff_id = $1", [staff]);
    expect(names.rows.map(row => row.device_name).sort()).toEqual(["スマホ", "端末4", "端末３"]);
    const html = await (await admin(new Request(origin + "/admin", { headers: { cookie: session } }))).text();
    expect(html).toContain("案内文とリンクをコピー");
    expect(html).toContain("リンクだけコピー");
    expect(html).not.toContain("端末名（");
    expect(html).not.toContain(next.token);
  });

  it.each([true, false])("スタッフの削除で対象の端末と招待を除去する（利用中 %s）", async active => {
    const { staff, session, issue } = await account();
    const device = cookie(await post("register", { token: await issue() }));
    const invite = await issue();
    await post("add", { name: "別のスタッフ" }, session);
    const other = (await db.query<{ id: string }>("SELECT id FROM guide_staff WHERE id <> $1", [staff])).rows[0].id;
    const otherInvite = (await (await post("issue", { staff: other }, session)).json()).token;
    const otherDevice = cookie(await post("register", { token: otherInvite }));
    if (!active) await post("stop", { staff }, session);
    const adminRequest = new Request(origin + "/admin", { headers: { cookie: session } });
    const html = await (await admin(adminRequest)).text();
    expect(html).toContain("スタッフを削除");
    expect(html).toContain("テストスタッフさんをスタッフ一覧から削除します。");
    expect(html).toContain("すべての端末と登録リンクが使えなくなります。");
    expect(html).toContain("この操作は取り消せません。");

    const input = { staff, name: "テストスタッフ", confirm: true };
    expect((await post("delete", input, session)).status).toBe(200);
    expect((await post("delete", input, session)).status).toBe(409);
    expect(await staffSession(new Headers({ cookie: device }))).toBeNull();
    expect((await post("register", { token: invite })).status).toBe(400);
    expect(await staffSession(new Headers({ cookie: otherDevice }))).not.toBeNull();
    expect(await adminSession(adminRequest.headers)).toBe(true);
    expect((await db.query("SELECT id FROM guide_staff")).rows).toEqual([{ id: other }]);
    expect((await db.query("SELECT staff_id FROM guide_invites")).rows).toEqual([{ staff_id: other }]);
    expect((await db.query("SELECT id FROM guide_devices")).rows).toHaveLength(1);
    expect((await (await admin(adminRequest)).text())).not.toContain("テストスタッフ");
  });

  it("削除の権限、送信元、確定の有無、対象IDと表示名を確認する", async () => {
    const { staff, session, issue } = await account();
    const device = cookie(await post("register", { token: await issue() }));
    const input = { staff, name: "テストスタッフ", confirm: true };
    for (const unauthenticated of ["", device]) {
      expect((await post("delete", input, unauthenticated)).status).toBe(403);
    }
    expect((await post("delete", input, session, "https://other.example")).status).toBe(403);
    for (const invalid of [{ confirm: false }, { confirm: "true" }, { staff: "invalid" }, { name: "" },
      { name: " テストスタッフ" }, { extra: true }]) {
      expect((await post("delete", { ...input, ...invalid }, session)).status).toBe(400);
    }
    await post("rename", { staff, name: "変更後" }, session);
    expect((await post("delete", input, session)).status).toBe(409);
    expect(await staffSession(new Headers({ cookie: device }))).not.toBeNull();
    expect((await db.query("SELECT display_name FROM guide_staff")).rows).toEqual([{ display_name: "変更後" }]);
  });

  it("途中で削除に失敗すると端末・招待・スタッフを全て戻す", async () => {
    const { staff, session, issue } = await account();
    const device = cookie(await post("register", { token: await issue() }));
    const pending = await issue();
    const run = db.query.bind(db);
    const failing = vi.spyOn(db, "query").mockImplementation(async (sql, params, options) => {
      if (sql.startsWith("DELETE FROM guide_staff")) throw new Error("failed");
      return run(sql, params, options);
    });
    try {
      expect((await post("delete", { staff, name: "テストスタッフ", confirm: true }, session)).status).toBe(503);
    } finally {
      failing.mockRestore();
    }
    expect(await staffSession(new Headers({ cookie: device }))).not.toBeNull();
    expect((await post("register", { token: pending })).status).toBe(200);
    expect((await db.query("SELECT id FROM guide_staff")).rows).toEqual([{ id: staff }]);
  });

  it("DB障害と本番設定不足では拒否する", async () => {
    const { issue } = await account();
    const device = cookie(await post("register", { token: await issue() }));
    const request = new NextRequest(origin, { headers: { cookie: device } });
    expect((await proxy(request)).headers.get("x-middleware-next")).toBe("1");
    vi.stubEnv("GUIDE_ADMIN_PASSWORD", "");
    expect((await proxy(request)).status).toBe(503);
    vi.stubEnv("GUIDE_ADMIN_PASSWORD", password);
    const fail = vi.spyOn(db, "query").mockRejectedValueOnce(new Error("offline"));
    expect((await proxy(request)).status).toBe(503);
    fail.mockRestore();
  });
});
