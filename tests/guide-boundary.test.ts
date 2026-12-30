import { afterEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/guide/route";
import { guideService } from "@/src/lib/guide/config";
import * as config from "@/src/lib/guide/config";
import { GuideService } from "@/src/lib/guide/service";
import { Unavailable } from "@/src/lib/guide/records";
import { NotionGuideStore } from "@/src/lib/guide/notion";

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
      body: JSON.stringify({ action, id: "plan-id", retry }),
    }));
    expect((await write("feedback")).status).toBe(400);
    expect(list).not.toHaveBeenCalled();
    const first = await write("save-reflection");
    expect(first.status).toBe(503);
    expect(await first.json()).toMatchObject({ retryable: true });
    expect((await write("save-reflection")).status).toBe(400);
    expect(create).not.toHaveBeenCalled();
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
