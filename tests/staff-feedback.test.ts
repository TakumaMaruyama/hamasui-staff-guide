import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/staff-feedback/route";

vi.mock("@/src/lib/access/session", () => ({ staffDenied: async () => null }));

const origin = "https://staff.example";
const shared = "44539952-7efd-8144-976e-000be1a45246";
const inbox = "44539952-7efd-81df-86fb-000b4352ff80";
const note = { course: "中級", date: "2026-01-12", observation: "顔を上げた", idea: "見本を見せた" };
const share = { action: "share", ...note, key: "fb5038c7-107d-4a55-9dbd-ad491eb60467" };
const request = { action: "request", body: "管理者だけの要望", key: "4ef29716-457a-40da-a481-bce9ed070ebe" };
const list = { action: "list" };

function post(input: unknown, sender = origin) {
  return POST(new Request(origin + "/api/staff-feedback", {
    method: "POST", headers: { origin: sender, "content-type": "application/json" },
    body: JSON.stringify(input),
  }));
}

type Part = { text: { content: string }; plain_text?: string };
type Property = { type?: string; title?: Part[]; rich_text?: Part[]; date?: { start: string }; select?: { name: string } };
type Page = { object: string; id: string; parent: { data_source_id: string }; properties: Record<string, Property> };
let pages: Page[] = [];
let writes = 0;
let failWrite = false;
let failRead = false;
let sources: string[] = [];

beforeEach(() => {
  pages = [];
  sources = [];
  writes = 0;
  failWrite = false;
  failRead = false;
  vi.stubEnv("REPLIT_DEPLOYMENT", "1");
  vi.stubEnv("GUIDE_ENABLED", "false");
  vi.stubEnv("NOTION_TOKEN", "official");
  vi.stubEnv("GUIDE_NOTION_TOKEN", crypto.randomUUID());
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    if (url.endsWith("/pages")) {
      writes++;
      if (failWrite) throw new Error("connection lost");
      const properties = Object.fromEntries(Object.entries(body.properties as Record<string, Property>).map(([name, prop]) => {
        const type = Object.keys(prop)[0] as "title" | "rich_text";
        const parts = prop[type];
        return [name, { type, ...prop, ...(Array.isArray(parts) ? {
          [type]: parts.map(part => ({ ...part, plain_text: part.text.content })),
        } : {}) }];
      }));
      const page = { object: "page", url: "https://notion.example/test", id: crypto.randomUUID(), parent: body.parent, properties };
      pages.push(page);
      return Response.json(page);
    }
    const source = url.split("/").at(-2);
    if (!source || !url.endsWith("/query")) throw new Error("unexpected call");
    sources.push(source);
    if (failRead) return Response.json({ object: "error", code: "restricted_resource", message: "No access" }, { status: 403 });
    const matches = pages.filter(page => page.parent.data_source_id === source &&
      (!body.filter.title || page.properties.ID.title?.[0].text.content === body.filter.title.equals));
    return Response.json({ object: "list", results: matches, has_more: false, next_cursor: null });
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("スタッフの振り返りと管理者宛ての要望", () => {
  it("本番の専用接続以外を拒否し、送信元・操作・入力・サイズを検証する", async () => {
    for (const [key, value] of [["REPLIT_DEPLOYMENT", "0"], ["GUIDE_NOTION_TOKEN", "official"],
      ["GUIDE_NOTION_TOKEN", ""], ["NOTION_TOKEN", ""]]) {
      const prior = process.env[key];
      vi.stubEnv(key, value);
      expect((await post(share)).status).toBe(503);
      vi.stubEnv(key, prior);
    }
    expect((await post(share, "https://other.example")).status).toBe(403);
    for (const input of [null, [], { action: "list-private" }, { ...list, source: inbox },
      { ...request, body: " " }, { ...request, body: "a".repeat(1201) }, { ...request, key: "bad" },
      { ...request, body: "a".repeat(17_000) }, { ...share, course: "その他" },
      { ...share, date: "2026-02-30" }, { ...share, date: "2099-01-01" },
      { ...share, observation: "" }, { ...share, idea: "a".repeat(601) }, { ...share, private: true }]) {
      const response = await post(input);
      expect(response.status).toBe(400);
      expect(response.headers.get("cache-control")).toContain("no-store");
    }
    expect(writes).toBe(0);
    expect(sources).toEqual([]);
  });

  it("要望は受信箱にだけ送り、公開一覧は共有した4項目だけを返す", async () => {
    expect(await (await post(request)).json()).toEqual({ ok: true });
    expect(sources).toEqual([inbox, inbox]);
    expect(pages[0].parent.data_source_id).toBe(inbox);
    expect(pages[0].properties).toMatchObject({
      種類: { select: { name: "投稿" } }, 状態: { select: { name: "受付" } },
      対象: { rich_text: [{ plain_text: "staff-request-v1" }] },
      本文: { rich_text: [{ plain_text: request.body }] },
    });
    sources = [];
    expect(await (await post(share)).json()).toEqual({ ok: true });
    expect(pages[1].parent.data_source_id).toBe(shared);
    expect(pages[1].properties).toMatchObject({
      種類: { select: { name: "振り返り" } }, 状態: { select: { name: "保存" } },
      対象: { rich_text: [{ plain_text: "staff-reflection-v1" }] },
    });
    expect(await (await post(list)).json()).toEqual({ notes: [note] });
    expect(sources).toEqual([shared, shared, shared]);
  });

  it("同時送信と再照合をまとめ、タイムアウト時は新規作成を繰り返さない", async () => {
    expect((await Promise.all([post(share), post(share)])).map(response => response.status)).toEqual([200, 200]);
    expect(writes).toBe(1);
    expect((await post({ ...share, observation: "変更" })).status).toBe(400);
    expect((await post({ ...request, retry: true })).status).toBe(503);
    expect(writes).toBe(1);
    failWrite = true;
    expect((await post(request)).status).toBe(503);
    failWrite = false;
    expect((await post(request)).status).toBe(503);
    expect((await post({ ...request, retry: true })).status).toBe(503);
    expect(writes).toBe(2);
  });

  it("同じIDかつ同じ内容の記録を1件にまとめ、非表示・競合・余分な項目を除く", async () => {
    await post(share);
    const duplicate = structuredClone(pages[0]);
    duplicate.id = crypto.randomUUID();
    duplicate.properties.受付日時 = { type: "date", date: { start: "2026-01-01T00:00:00Z" } };
    pages.push(duplicate);
    expect(await (await post(list)).json()).toEqual({ notes: [note] });
    duplicate.properties.状態 = { type: "select", select: { name: "非表示" } };
    expect(await (await post(list)).json()).toEqual({ notes: [] });
    pages.pop();
    for (const body of ["{}", JSON.stringify({ ...note, private: "要望" }), "null", "invalid"]) {
      pages[0].properties.本文 = { type: "rich_text", rich_text: [{ text: { content: body }, plain_text: body }] };
      expect(await (await post(list)).json()).toEqual({ notes: [] });
    }
  });

  it("入力の修正を許可し、同一IDでの内容の差し替えは拒否する", async () => {
    const invalid = await post({ ...request, body: "本文\u0000" });
    expect(invalid.status).toBe(400);
    expect(await invalid.json()).toMatchObject({ retryable: true });
    expect(writes).toBe(0);
    expect((await post(request)).status).toBe(200);
    const changed = await post({ ...request, body: "別の内容" });
    expect(changed.status).toBe(400);
    expect(await changed.json()).not.toHaveProperty("retryable");
  });

  it("保存先の初回照合に失敗したら保存しない", async () => {
    failRead = true;
    const response = await post(request);
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ retryable: true });
    expect(writes).toBe(0);
  });

  it("短時間の連続操作に上限を設ける", async () => {
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 120_000);
    try {
      for (let i = 0; i < 60; i++) expect((await post(list)).status).toBe(200);
      expect((await post(list)).status).toBe(429);
      expect(sources).toHaveLength(60);
    } finally {
      vi.restoreAllMocks();
    }
  });
});
