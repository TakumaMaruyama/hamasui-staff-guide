import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/guide/route";
import { guideService } from "@/src/lib/guide/config";
import * as config from "@/src/lib/guide/config";
import { GuideService } from "@/src/lib/guide/service";
import { Unavailable, type Entry } from "@/src/lib/guide/records";
import { NotionGuideStore, type GuideStore } from "@/src/lib/guide/notion";

vi.mock("@/src/lib/manuals/server", () => ({ loadManualSnapshot: vi.fn() }));

const url = "https://staff.example/api/guide";
function request(action: string, origin?: string) {
  return new Request(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...(origin ? { origin } : {}) },
    body: JSON.stringify({ action }),
  });
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("スタッフAPIの境界", () => {
  it("送信元を検証し、未設定では保存と読み取りを停止する", async () => {
    vi.stubEnv("GUIDE_ENABLED", "false");
    expect((await POST(request("post"))).status).toBe(403);
    expect((await POST(request("posts", "https://other.example"))).status).toBe(403);
    expect((await POST(request("posts", "https://staff.example"))).status).toBe(503);
  });

  it("旧画面からの保存は拒否し、クラス一覧取得の失敗は安全に再試行できる", async () => {
    const store = new NotionGuideStore("fixture", { public: "public", private: "private", class: "class" });
    const list = vi.spyOn(store, "list").mockRejectedValueOnce(new Unavailable()).mockResolvedValue([]);
    const create = vi.spyOn(store, "create");
    vi.spyOn(config, "guideService").mockReturnValue(new GuideService(store, "fixture"));
    const write = (action: string, retry = false) => POST(new Request(url, {
      method: "POST", headers: { "content-type": "application/json", origin: "https://staff.example" },
      body: JSON.stringify({ action, id: "plan-id", retry, notes: ["気づき", ""] }),
    }));
    expect((await write("feedback")).status).toBe(400);
    expect(list).not.toHaveBeenCalled();
    const first = await write("save-reflection");
    expect(first.status).toBe(503);
    expect(await first.json()).toMatchObject({ retryable: true });
    expect((await write("save-reflection")).status).toBe(400);
    expect(create).not.toHaveBeenCalled();
  });

  it("同月・同クラスの1回分と4回分を別IDで保存し、署名済みの日付の変更は拒否する", async () => {
    const store = new NotionGuideStore("fixture", { public: "public", private: "private", class: "class" });
    const rows: Entry[] = [];
    const memory: GuideStore = store;
    vi.spyOn(memory, "find").mockImplementation(async (_, id) => rows.find(row => row.id === id));
    vi.spyOn(store, "create").mockImplementation(async (_, row) => { rows.push(row); return row; });
    vi.spyOn(store, "list").mockImplementation(async () => rows);
    const service = new GuideService(store, "fixture");
    vi.spyOn(config, "guideService").mockReturnValue(service);
    const submit = (body: Record<string, unknown>) => POST(new Request(url, {
      method: "POST", headers: { "content-type": "application/json", origin: "https://staff.example" },
      body: JSON.stringify(body),
    }));
    const round = ["準備", "キック", "呼吸", "姿勢", "復習", "記録"].map((name, i) => ({
      name, category: name, minutes: 5, href: "", focus: i === 3,
    }));
    const base = { course: "初級", group: "水曜18時", month: "2026-11", people: 8, minutes: 30, focus: "" };
    const one = { ...base, count: 1, date: "2026-11-25", dates: ["2026-11-25"], rounds: [round] };
    const four = { ...base, count: 4, date: "2026-11-25", dates: ["2026-11-25", "2026-12-02", "2026-12-09", "2026-12-16"], rounds: [round, round, round, round] };
    const write = (plan: object) => ({ action: "save", key: randomUUID(), plan, signature: service.signPlan(plan) });
    const first = write(one);
    expect((await submit({ ...first, plan: { ...one, date: "2026-11-18" } })).status).toBe(400);
    expect((await submit({ ...base, action: "draft", count: 1 })).status).toBe(400);
    expect((await submit({ ...base, action: "draft", count: 3 })).status).toBe(400);
    expect((await submit({ ...base, action: "draft", count: 4 })).status).toBe(400);
    for (const date of ["2026-11-26", "2026-11-29", "2026-11-31", "2026-12-02", "2026-11-27"]) {
      expect((await submit({ ...base, action: "draft", count: 4, date })).status).toBe(400);
    }
    expect((await submit(write({ ...four, dates: four.dates.slice(0, 3) }))).status).toBe(400);
    const response = await Promise.all([submit(first), submit(write(four))]);
    expect(response.map(result => result.status)).toEqual([200, 200]);
    expect(rows).toHaveLength(2);
    expect(rows[0].target).toBe(rows[1].target);
    expect(rows[0].id).not.toBe(rows[1].id);
    const plans = (await (await submit({ action: "plans" })).json()).plans;
    expect(plans.map((item: { plan: object }) => item.plan)).toEqual(expect.arrayContaining([one, four]));
    const feedback = {
      action: "save-reflection", key: randomUUID(), id: rows[0].id, course: base.course, group: base.group, month: base.month,
      date: "2026-12-02", round: 1, level: "簡単", notes: ["声かけ", "短く区切る"], scores: ["", "", "", "", "", ""],
    };
    for (const change of [{ date: "2026-11-26" }, { date: undefined }, { date: "2099-01-01" }, { status: "実施" }, { notes: ["", "", ""] }]) {
      expect((await submit({ ...feedback, ...change })).status).toBe(400);
    }
    const direct = { action: "save-direct-reflection", key: randomUUID(), course: "初級", date: "2026-12-02", level: "簡単" };
    for (const notes of [["", "工夫"], [" 　\n\t", "工夫"], ["", ""]]) {
      expect((await submit({ ...feedback, notes })).status).toBe(400);
      expect((await submit({ ...direct, notes })).status).toBe(400);
    }
    expect(rows).toHaveLength(2);
    expect((await submit(feedback)).status).toBe(200);
    expect(rows[2]).toMatchObject({ parent: rows[0].id, target: rows[0].target });
    expect(JSON.parse(rows[2].body)).toMatchObject({ date: feedback.date, round: 1, notes: feedback.notes });
    expect(rows[3].body).not.toMatch(/2026|水曜|12月|実施/);
    expect((await submit({ ...direct, notes: [" 気づき ", ""] })).status).toBe(200);
    expect(JSON.parse(rows[4].body).notes).toEqual(["気づき", ""]);
    expect(rows[5].body).toContain("気づき");
  });

  it("同一のリアクションは時刻差を許容し、状態が食い違うときは隠す", async () => {
    const row = (created: string, state = "公開") => ({
      object: "page", id: created, url: "https://fixture.invalid/",
      properties: {
        ID: { type: "title", title: [{ plain_text: "same-reaction" }] },
        種類: { type: "select", select: { name: "リアクション" } },
        状態: { type: "select", select: { name: state } },
        親ID: { type: "rich_text", rich_text: [{ plain_text: "topic" }] },
        対象: { type: "rich_text", rich_text: [] },
        本文: { type: "rich_text", rich_text: [] },
        受付日時: { type: "date", date: { start: created } },
      },
    });
    const first = row("2026-01-01T00:00:00Z");
    const second = row("2026-01-01T00:00:01Z");
    const results = [first, second];
    vi.stubGlobal("fetch", async () => Response.json({ results, has_more: false, next_cursor: null }));
    const store = new NotionGuideStore("fixture", { public: "public", private: "private", class: "class" });
    expect(await store.list("public")).toMatchObject([{ state: "公開" }]);
    results.push(row("2026-01-01T00:00:02Z", "非表示"));
    expect(await store.list("public")).toMatchObject([{ state: "非表示" }]);
  });

  it("保存先の重複や公式と同じトークンは拒否する", () => {
    vi.stubEnv("GUIDE_ENABLED", "true");
    vi.stubEnv("GUIDE_SIGNING_KEY", "a".repeat(64));
    vi.stubEnv("NOTION_TOKEN", "manual");
    vi.stubEnv("GUIDE_NOTION_TOKEN", "manual");
    vi.stubEnv("GUIDE_PUBLIC_SOURCE_ID", "1".repeat(32));
    vi.stubEnv("GUIDE_PRIVATE_SOURCE_ID", "2".repeat(32));
    vi.stubEnv("GUIDE_CLASS_SOURCE_ID", "3".repeat(32));
    expect(() => guideService()).toThrow(Unavailable);
    vi.stubEnv("GUIDE_NOTION_TOKEN", "record");
    vi.stubEnv("GUIDE_PRIVATE_SOURCE_ID", "11111111-1111-1111-1111-111111111111");
    expect(() => guideService()).toThrow(Unavailable);
  });
});
