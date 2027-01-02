import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/guide/route";
import { registeredMethods } from "@/src/lib/guide/practice-methods";
import { manualIndex } from "@/src/lib/notion/initial-manual";
import { guideService } from "@/src/lib/guide/config";
import { loadManualSnapshot } from "@/src/lib/manuals/server";
import * as notion from "@/src/lib/notion";
import * as config from "@/src/lib/guide/config";
import { GuideService } from "@/src/lib/guide/service";
import { Unavailable, type Entry } from "@/src/lib/guide/records";
import { NotionGuideStore, type GuideStore } from "@/src/lib/guide/notion";

vi.mock("@/src/lib/access/session", () => ({ staffDenied: async () => null }));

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

describe("閲覧専用のメニュー例", () => {
  const input = {
    action: "preview", course: "中級", count: 4, date: "2026-11-25", month: "2026-11",
    minutes: 50, people: 8, focus: "クロールの息継ぎ",
  };
  const submit = (body: Record<string, unknown>, origin = "https://staff.example") => POST(new Request(url, {
    method: "POST", headers: { "content-type": "application/json", origin }, body: JSON.stringify(body),
  }));

  async function fixture(source: "stale" | "fresh", indexOnly = false) {
    vi.stubEnv("GUIDE_ENABLED", "false");
    const children = (names: string[]) => names.map(title => ({
      id: title, type: "child_page", child_page: { title },
    }));
    const entries: Record<string, notion.NotionRecord[]> = {
      root: [{ id: "db", type: "child_database", child_database: { title: "B業務DB" } }],
      中級: children(["クロール", "背面キック", "息継ぎのリズム", "潜水", "自由泳ぎ"]),
    };
    const methods = registeredMethods("クロール")!;
    entries["クロール"] = [
      { id: "head", type: "heading_1", heading_1: { rich_text: [{ plain_text: "指導のポイント" }] } },
      { id: "hint", type: "callout", callout: { icon: { emoji: "👀" }, rich_text: [{ plain_text: "古い本文のヒント" }] } },
      { id: "examples", type: "toggle", has_children: true, toggle: { rich_text: [{ plain_text: "メニューで使える練習例（4通り）" }] } },
    ];
    entries.examples = methods.map(([cue, activity], i) => ({
      id: "crawl-" + i, type: "numbered_list_item",
      numbered_list_item: { rich_text: [{ plain_text: cue, annotations: { bold: true } }, { plain_text: "　" + activity }] },
    }));
    const retrievePage = vi.fn(async (id: string) => ({
      id, properties: { title: { type: "title", title: [{ plain_text: id }] } },
      last_edited_time: "2026-01-01T00:00:00Z",
      parent: id === "root" ? { type: "workspace", workspace: true } : { type: "page_id", page_id: id === "中級" ? "root" : "中級" },
    }));
    const gateway = {
      retrievePage,
      listBlockChildren: async (id: string) => ({ hasMore: false, results: entries[id] ?? [
        { id: id + "head", type: "heading_1", heading_1: { rich_text: [{ plain_text: "指導のポイント" }] } },
        { id: id + "callout", type: "callout", callout: { icon: { emoji: "👀" }, rich_text: [{ plain_text: "古い本文のヒント" }] } },
        ...(id === "潜水" ? [{ id: "safe", type: "heading_2", heading_2: { rich_text: [{ plain_text: "安全上の注意" }] } }] : []),
      ] }),
      retrieveDatabase: async () => ({ data_sources: [{ id: "source" }] }),
      queryDataSource: async () => ({ results: [{ ...await retrievePage("中級"), object: "page", properties: {
        title: { type: "title", title: [{ plain_text: "中級" }] },
      } }], hasMore: false }),
    };
    const repo = new notion.NotionManualRepository({ gateway, rootPageId: "root" });
    const { snapshot } = await repo.getSnapshot();
    retrievePage.mockClear();
    vi.spyOn(notion, "getManualRepository").mockReturnValue(repo);
    vi.mocked(loadManualSnapshot).mockResolvedValue({ ok: true, data: { snapshot: indexOnly ? manualIndex(snapshot) : snapshot, source } });
    return { retrievePage, repo };
  }

  it.each(["fresh", "stale"] as const)("全リンクを照合し、%sでも同じ重点の4回分を作る", async source => {
    const { retrievePage } = await fixture(source);
    const service = vi.spyOn(config, "guideService");
    const response = await submit(input);
    expect(response.status).toBe(200);
    const answer = await response.json();
    expect(answer).not.toHaveProperty("signature");
    expect(answer.plan.dates).toEqual(["2026-11-25", "2026-12-02", "2026-12-09", "2026-12-16"]);
    expect(answer.plan.rounds[0].map((item: { minutes: number }) => item.minutes).sort((a: number, b: number) => a - b)).toEqual([2, 5, 7, 8, 8, 8, 12]);
    expect(answer.plan.rounds[0].find((item: { focus?: boolean }) => item.focus).name).toBe("息継ぎのリズム");
    expect(retrievePage.mock.calls.map(([id]) => id).sort()).toEqual(["root", "中級", "クロール", "背面キック", "息継ぎのリズム", "潜水", "自由泳ぎ"].sort());
    expect(JSON.stringify(answer).includes("古い本文のヒント")).toBe(source === "fresh");
    expect(service).not.toHaveBeenCalled();
    const single = await (await submit({ ...input, count: 1, focus: "息継ぎで前の手が沈む" })).json();
    expect(single.plan.rounds).toHaveLength(1);
    expect(single.plan.rounds[0].find((item: { focus?: boolean }) => item.focus).name).toBe("クロール");
    expect(single.plan.focus).toBe("息継ぎで前の手が沈む");
    const diving = await (await submit({ ...input, focus: "潜水" })).json();
    expect(diving.plan.rounds.every((row: { name: string; focus?: boolean }[]) =>
      row.some(item => item.name === "潜水" && item.focus))).toBe(true);
  });

  it.each([false, true])("起動時も照合済みの練習位置だけを返す（本文なしの索引 %s）", async indexOnly => {
    const { retrievePage } = await fixture("stale", indexOnly);
    const response = await submit({ ...input, focus: "クロール" });
    expect(response.status).toBe(200);
    const answer = await response.json();
    expect(answer.linksOnly).toBe(true);
    expect(JSON.stringify(answer)).not.toContain("古い本文のヒント");
    const methods = registeredMethods("クロール")!;
    const targets = answer.plan.rounds.map((row: { focus?: boolean; practice: string; practiceAnchor?: string }[]) => {
      const item = row.find(entry => entry.focus)!;
      expect(item.practiceAnchor).toBe("block-crawl-" + methods.findIndex(([, activity]) => activity === item.practice));
      return item.practiceAnchor;
    });
    expect(new Set(targets).size).toBe(4);
    expect(retrievePage.mock.calls.some(([id]) => id === "クロール")).toBe(true);
  });

  it.each(["fresh", "stale"] as const)("記事の更新を検知したら練習位置を返さない（%s）", async source => {
    const { retrievePage } = await fixture(source);
    const retrieve = retrievePage.getMockImplementation()!;
    retrievePage.mockImplementation(async id => ({
      ...await retrieve(id), ...(id === "クロール" && { last_edited_time: "2026-11-01" }),
    }));
    const response = await submit({ ...input, count: 1, focus: "クロール" });
    expect(response.status).toBe(200);
    const result = await response.json();
    expect(result.linksOnly).toBe(true);
    expect(JSON.stringify(result)).not.toMatch(/古い本文のヒント|practiceAnchor/);
  });

  it("更新された本文を使わず、権限を失った記事や親を含む案は返さない", async () => {
    const { retrievePage, repo } = await fixture("fresh");
    const original = await retrievePage("root");
    retrievePage.mockResolvedValueOnce({ ...original, last_edited_time: "2026-11-01" });
    const updated = await submit(input);
    expect(updated.status).toBe(503);
    expect((await updated.json()).error).toContain("安全上の注意");
    retrievePage.mockResolvedValueOnce({ ...original, last_edited_time: "2026-11-01" });
    const result = await (await submit({ ...input, count: 1, variant: 0 })).json();
    expect(result.linksOnly).toBe(true);
    expect(JSON.stringify(result)).not.toContain("古い本文のヒント");
    const article = await retrievePage("クロール");
    const retrieve = retrievePage.getMockImplementation()!;
    retrievePage.mockImplementation(async id => id === "クロール" ? {
      ...article, properties: { title: { type: "title", title: [{ plain_text: "潜水" }] } },
    } : retrieve(id));
    const renamed = await submit(input);
    expect(renamed.status).toBe(503);
    expect((await renamed.json()).error).toContain("更新を確認");
    retrievePage.mockRejectedValueOnce({ status: 403 });
    expect((await submit(input)).status).toBe(503);
    await expect(repo.getSnapshot()).rejects.toThrow("Manual root unavailable");
  });

  it("余分な送信項目、休館日、不正な条件、別オリジンを拒否する", async () => {
    vi.stubEnv("GUIDE_ENABLED", "false");
    expect((await submit(input, "https://other.example")).status).toBe(403);
    for (const change of [
      { variant: -1 }, { variant: 1.5 }, { variant: "1" }, { group: "水曜18時" }, { idea: "id" }, { signature: "id" }, { history: [] }, { people: 0 }, { people: 101 },
      { minutes: 9 }, { minutes: 181 }, { count: 2 }, { date: "2026-11-26" }, { date: "2026-11-29" },
      { date: "2026-11-31" }, { focus: "潜水で息止め" }, { focus: "クジラ" }, { focus: "息ができない" }, { focus: "自由入力" },
    ]) expect((await submit({ ...input, ...change })).status).toBe(400);
    for (const action of ["draft", "save", "post", "plans", "replace", "adopt", "search", "save-reflection", "save-direct-reflection"]) {
      expect((await submit({ ...input, action })).status).toBe(503);
    }
  });
});
