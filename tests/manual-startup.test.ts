import { afterEach, describe, expect, it, vi } from "vitest";
import { ManualSnapshotCache } from "../src/lib/notion/cache";
import type { NotionGateway, NotionRecord } from "../src/lib/notion/gateway";
import { initialBodyLifetime, readInitialManual, writeInitialManual } from "../src/lib/notion/initial-manual";
import { NotionManualRepository } from "../src/lib/notion/repository";
import { blockFromNotion, pageFromBlocks } from "../src/lib/notion/transform";

const time = Date.parse("2026-01-01T00:00:00Z");
const root = { type: "workspace", workspace: true };
const parent = (id: string) => ({ type: "page_id", page_id: id });
const child = (id: string, title: string) => ({ id, type: "child_page", child_page: { title } });
const body = (text: string) => ({ id: "text", type: "paragraph", paragraph: { rich_text: [{ plain_text: text }] } });
const heading = { id: "head", type: "heading_1", heading_1: { rich_text: [{ plain_text: "見出し" }] } };

function setup(age = 0) {
  let now = time + age;
  const parents: Record<string, NotionRecord> = { root, course: parent("root"), article: parent("course") };
  const children: Record<string, NotionRecord[]> = {
    root: [child("course", "初級")],
    course: [child("article", "顔つけ")],
    article: [heading, body("前の本文")],
  };
  const gateway = {
    retrievePage: vi.fn(async (id: string): Promise<NotionRecord> => ({ id, parent: parents[id] })),
    listBlockChildren: vi.fn(async (id: string) => ({ results: children[id], hasMore: false })),
    retrieveDatabase: async () => ({}),
    queryDataSource: async () => ({ results: [], hasMore: false }),
  } satisfies NotionGateway;
  const repository = (cache?: ManualSnapshotCache) => new NotionManualRepository({
    rootPageId: "root", gateway, cache, now: () => new Date(now),
  });
  return {
    gateway, parents, children, repository, advance: (ms: number) => { now += ms; },
    async cold() {
      const snapshot = (await repository().getSnapshot()).snapshot;
      snapshot.syncedAt = new Date(time).toISOString();
      const cache = new ManualSnapshotCache({ initial: snapshot, now: () => now, refreshCooldownMs: 0 });
      const repo = repository(cache);
      const release = Promise.withResolvers<{ results: NotionRecord[]; hasMore: boolean }>();
      gateway.listBlockChildren.mockClear().mockImplementationOnce(() => release.promise);
      const data = await repo.getSnapshot();
      const page = data.snapshot.pages.find(item => item.id === "article")!;
      return { repo, data, page, release: () => release.resolve({ results: children.root, hasMore: false }) };
    },
  };
}

describe("Autoscale manual startup", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it.each([403, 404])("blocks the first home and search reads when the root is unavailable (%i)", async status => {
    const fixture = setup();
    const { gateway, repository } = fixture;
    const snapshot = (await repository().getSnapshot()).snapshot;
    gateway.retrievePage.mockClear().mockRejectedValueOnce({ status });
    gateway.listBlockChildren.mockClear();
    const repo = repository(new ManualSnapshotCache({ initial: snapshot, now: () => time }));
    const reads = await Promise.allSettled([repo.getSnapshot(), repo.getSnapshot()]);
    expect(reads.every(result => result.status === "rejected")).toBe(true);
    expect(gateway.retrievePage.mock.calls).toEqual([["root"]]);
    expect(gateway.listBlockChildren).not.toHaveBeenCalled();
    await expect(repo.getSnapshot()).rejects.toBeDefined();
    expect((await repo.getSnapshot(true)).snapshot.pages).toHaveLength(3);
  });

  it("keeps only headings after expiry and shares an independent article read", async () => {
    const fixture = setup(initialBodyLifetime);
    const { repo, data, page, release } = await fixture.cold();
    expect(data.warning).toBe("index");
    expect(page.plainText).toBe("");
    expect(page.headings[0].text).toBe("見出し");
    fixture.children.article = [body("更新された原本")];
    const first = await repo.getPage(data, page);
    expect(first?.plainText).toBe("更新された原本");
    expect(await repo.getPage(data, page)).toBe(first);
    expect(fixture.gateway.listBlockChildren.mock.calls).toEqual([["root", undefined], ["article", undefined]]);
    release();
  });

  it("allows a recent fallback only after access verification and never for urgent content", async () => {
    const fixture = setup(initialBodyLifetime - 1);
    const { repo, data, page, release } = await fixture.cold();
    fixture.gateway.listBlockChildren.mockRejectedValue(new Error("offline"));
    expect(await repo.getPage(data, page)).toBe(page);
    await expect(repo.getPage(data, page, true)).rejects.toThrow("offline");
    fixture.advance(1);
    await expect(repo.getPage(data, page)).rejects.toThrow("offline");
    release();
  });

  it.each([403, 404])("removes pages denied by block listing (%i) until a successful refresh", async status => {
    const fixture = setup();
    const { repo, data, page, release } = await fixture.cold();
    fixture.gateway.listBlockChildren.mockRejectedValueOnce({ status });
    expect(await repo.getPage(data, page)).toBeUndefined();
    expect(await repo.getPage(data, page)).toBeUndefined();
    const hidden = (await repo.getSnapshot()).snapshot;
    expect(hidden.pages.map(item => item.id)).toEqual(["root", "course"]);
    expect(hidden.pages[1].blocks).toEqual([]);
    release();
    expect((await repo.getSnapshot(true)).snapshot.pages).toHaveLength(2);
    expect((await repo.getSnapshot(true)).snapshot.pages).toHaveLength(3);
  });

  it.each(["article", "course", "root"])("rechecks %s after fetching an article", async id => {
    const fixture = setup();
    const { repo, data, page, release } = await fixture.cold();
    fixture.gateway.listBlockChildren.mockImplementationOnce(async () => {
      fixture.parents[id] = parent("outside");
      return { results: fixture.children.article, hasMore: false };
    });
    expect(await repo.getPage(data, page)).toBeUndefined();
    expect(await repo.getPage(data, page)).toBeUndefined();
    release();
  });

  it("handles a page already moved before the article request", async () => {
    const fixture = setup();
    const { repo, data, page, release } = await fixture.cold();
    fixture.parents.article = parent("outside");
    expect(await repo.getPage(data, page)).toBeUndefined();
    expect(fixture.gateway.listBlockChildren).toHaveBeenCalledTimes(1);
    release();
  });

  it.each(["緊急時対応", "顔つけ"])("keeps source order and limits concurrent section reads for %s", async title => {
    const fixture = setup();
    fixture.children.course = [child("article", title)];
    const { repo, page, data, release } = await fixture.cold();
    const sections = Array.from({ length: 8 }, (_, index) => ({
      id: "section-" + index, type: "toggle", has_children: true, toggle: { rich_text: [{ plain_text: "手順" + index }] },
    }));
    fixture.children.article = [heading, ...sections];
    const delays = [200, 100, 100, 200, 100, 200, 100, 200];
    let active = 0;
    let peak = 0;
    const completed: string[] = [];
    vi.useFakeTimers();
    fixture.gateway.listBlockChildren.mockImplementation(async id => {
      if (id === "article") return { results: fixture.children.article, hasMore: false };
      const index = sections.findIndex(section => section.id === id);
      peak = Math.max(peak, ++active);
      await new Promise(resolve => setTimeout(resolve, delays[index]));
      active--;
      completed.push(id);
      return { results: [{ ...body("本文" + index), id: "text-" + index }], hasMore: false };
    });
    const result = repo.getPage(data, page, true);
    await vi.advanceTimersByTimeAsync(700);
    if (title === "緊急時対応") expect(completed).toHaveLength(8);
    await vi.runAllTimersAsync();
    const current = await result;
    expect(peak).toBe(title === "緊急時対応" ? 2 : 1);
    expect(current?.blocks.map(block => block.id)).toEqual([heading.id, ...sections.map(block => block.id)]);
    const expected = ["見出し", ...sections.flatMap((_, i) => ["手順" + i, "本文" + i])];
    expect(current?.plainText).toBe(expected.join("\n"));
    expect(fixture.gateway.listBlockChildren).toHaveBeenCalledTimes(10);
    release();
  });

  it.each([403, 404, 503])("does not return an old emergency article after a section fails (%i)", async status => {
    const fixture = setup();
    fixture.children.course = [child("article", "緊急時対応")];
    const { repo, page, data, release } = await fixture.cold();
    const sections = ["one", "two", "three"].map(id => ({ id, type: "toggle", has_children: true, toggle: {} }));
    const wait = Promise.withResolvers<{ results: NotionRecord[]; hasMore: boolean }>();
    fixture.gateway.listBlockChildren.mockImplementation(async id => {
      if (id === "article") return { results: sections, hasMore: false };
      if (id === "one") throw { status };
      return wait.promise;
    });
    const result = repo.getPage(data, page, true);
    if (status === 503) await expect(result).rejects.toMatchObject({ status });
    else expect(await result).toBeUndefined();
    wait.resolve({ results: [], hasMore: false });
    await new Promise(resolve => setImmediate(resolve));
    expect(fixture.gateway.listBlockChildren.mock.calls.map(([id]) => id)).toEqual(["root", "article", "one", "two"]);
    release();
  });

  it("does not silently serve expired data during manual refresh cooldown", async () => {
    let now = time;
    const cache = new ManualSnapshotCache({ now: () => now, ttlMs: 1 });
    const loader = async () => ({ pages: [], rootPageId: "root", syncedAt: new Date(time).toISOString() });
    await cache.get(loader, true);
    now++;
    expect(await cache.get(loader, true)).toMatchObject({ source: "stale", warning: "refreshing", cooldown: true });
  });
});

describe("deployment manual index", () => {
  const token = "test-token-only";
  const titles = ["初級", "中級", "上級", "チャレンジ"];
  const page = (id: string, title: string, blocks: NotionRecord[], parentId?: string) => pageFromBlocks({
    id, title, slug: id, parentId, breadcrumbs: [], blocks: blocks.map(block => blockFromNotion(block)),
    sourceParent: parentId ? "page_id:" + parentId : "workspace",
  });
  function snapshot() {
    const database = blockFromNotion({ id: "db", type: "child_database", child_database: { title: "B業務DB" } },
      titles.map(title => blockFromNotion(child(title, title))));
    const main = page("root", "スタッフガイド", []);
    main.blocks.push(database);
    return {
      rootPageId: "root", syncedAt: new Date(time).toISOString(), pages: [
        main, ...titles.map(title => page(title, title, [], "root")),
        page("article", "顔つけ", [
          body("本文 https://example.invalid/?signed=secret"),
          { id: "image", type: "image", image: { file: { url: "https://example.invalid/hs-v4-intro.svg?key=secret" } } },
        ], "初級"),
        page("urgent", "緊急時対応", [body("手順")], "root"),
      ],
    };
  }

  it.each(["urgent", "中級", "article"])("refuses a build with %s missing", id => {
    const data = snapshot();
    data.pages = data.pages.filter(page => page.id !== id);
    expect(() => writeInitialManual(data, token)).toThrow("Incomplete manual");
  });

  it("rejects mismatched credentials, root, time and tampered data", async () => {
    const fs = await import("node:fs");
    const file = ".next/server/manual-index.json";
    const { mkdtempSync, mkdirSync, rmSync } = fs;
    const folder = mkdtempSync("index-test-");
    const cwd = process.cwd();
    try {
      process.chdir(folder);
      mkdirSync(".next/server", { recursive: true });
      writeInitialManual(snapshot(), token);
      const content = fs.readFileSync(file, "utf8");
      expect(content).not.toContain("secret");
      expect(content).not.toContain(token);
      expect(content).toContain("hs-v4-intro.svg");
      expect(readInitialManual(token, "root", time)?.pages).toHaveLength(7);
      expect(readInitialManual("another-token", "root", time)).toBeUndefined();
      expect(readInitialManual(token, "another-root", time)).toBeUndefined();
      expect(readInitialManual(token, "root", time - 1)).toBeUndefined();
      fs.writeFileSync(file, content.replace("本文", "改変"));
      expect(readInitialManual(token, "root", time)).toBeUndefined();
    } finally {
      process.chdir(cwd);
      rmSync(folder, { recursive: true, force: true });
    }
  });
});
