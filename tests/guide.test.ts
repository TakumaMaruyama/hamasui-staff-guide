import { randomUUID } from "node:crypto";
import { describe, it, expect, vi } from "vitest";
import type { GuideStore } from "@/src/lib/guide/notion";
import { GuideService, RateLimited } from "@/src/lib/guide/service";
import { history, report, BadInput, Expired, Unavailable, type Destination, type Entry } from "@/src/lib/guide/records";
import { answerSearch } from "@/src/lib/guide/ai";
import { officialSearch, safeText, safePassage, consultation, emergencySearch } from "@/src/lib/guide/search";
import type { ManualSnapshot } from "@/src/types/manual";

export class MemoryStore implements GuideStore {
  readonly rows: Record<Destination, Entry[]> = { public: [], private: [], class: [] };
  list = vi.fn(async (source: "public" | "class") => this.rows[source].slice());
  find = vi.fn(async (source: Destination, id: string) => this.rows[source].find(row => row.id === id));
  create = vi.fn(async (source: Destination, row: Entry) => {
    this.rows[source].push(row);
    return row;
  });
  cancel = vi.fn(async (source: "public" | "private", id: string) => {
    const row = await this.find(source, id);
    if (row) row.state = "取消";
  });
}
function setup() {
  const store = new MemoryStore();
  let time = Date.parse("2026-08-31T11:59:00Z");
  const restart = () => new GuideService(store, "test-secret", () => time);
  const service = restart();
  return { service, store, restart, tick: (ms: number) => { time += ms; }, now: () => time };
}
const post = (body = "バタ足の工夫") => ({ key: randomUUID(), body, target: "ideas" });

describe("公開範囲・再送・取り消し", () => {
  it("宛先ごとに分離し、非公開返信で公開側を変更しない", async () => {
    const { service, store } = setup();
    const input = post();
    const root = await service.post(input);
    const before = await service.posts("");
    await expect(service.post({ ...input, private: "true" })).rejects.toThrow(BadInput);
    const privatePost = await service.post({ ...input, private: true });
    expect(privatePost).not.toHaveProperty("id");
    await service.post({ ...post(), parent: root.id, private: true });
    expect(store.rows.private).toHaveLength(2);
    expect(await service.posts("")).toEqual(before);
    expect(store.list.mock.calls.every(([source]) => source === "public")).toBe(true);
    await service.cancel({ ...privatePost, key: input.key, private: true });
    expect(await service.posts("")).toEqual(before);
  });

  it("同時処理と再起動後の再送を1件にまとめ、対象別に匿名の反応を数える", async () => {
    const { service, store, restart } = setup();
    const input = post();
    const [first, second] = await Promise.all([service.post(input), service.post(input)]);
    expect(second).toEqual(first);
    expect(await restart().post(input)).toEqual(first);
    expect(store.rows.public).toHaveLength(1);
    await expect(service.post({ ...input, body: "別の投稿" })).rejects.toThrow(BadInput);
    const browser = randomUUID();
    await Promise.all([service.react(first.id, browser), service.react(first.id, browser)]);
    await restart().react(first.id, browser);
    expect((await service.posts(browser))[0]).toMatchObject({ reactions: 1, liked: true });
    await service.react(first.id, randomUUID());
    expect((await service.posts(browser))[0].reactions).toBe(2);
    expect(JSON.stringify(store.rows)).not.toContain(browser);
    const reply = await service.post({ ...post(), parent: first.id });
    await service.react(reply.id, browser);
    expect((await service.posts(browser)).find(row => row.id === reply.id)?.reactions).toBe(1);
  });

  it("59秒の取消、権限不一致、期限切れ、親子の非表示を検証する", async () => {
    const { service, store, tick, restart } = setup();
    const input = post();
    const root = await service.post(input);
    const result = await service.post({ ...post(), parent: root.id });
    const other = post();
    const response = await service.post({ ...other, parent: root.id });
    await expect(service.cancel({ ...root, key: randomUUID() })).rejects.toThrow(BadInput);
    tick(59_000);
    await restart().cancel({ ...response, key: other.key });
    expect((await service.posts("")).map(row => row.id)).toEqual([root.id, result.id].sort());
    await service.cancel({ ...root, key: input.key });
    expect(await service.posts("")).toEqual([]);
    const late = await service.post(post());
    const lateInput = post();
    const later = await service.post(lateInput);
    await service.post({ ...post(), parent: later.id });
    tick(60_000);
    await expect(service.cancel({ ...later, key: lateInput.key })).rejects.toThrow(Expired);
    store.rows.public.find(row => row.id === later.id)!.state = "非表示";
    expect((await service.posts("")).map(row => row.id)).toEqual([late.id]);
  });

  it("書込後の応答消失は再照合し、未確定の書込を自動で重ねない", async () => {
    const { service, store, restart } = setup();
    store.create.mockImplementationOnce(async (source, row) => {
      store.rows[source].push(row);
      throw new Error();
    });
    expect(await service.post(post())).toHaveProperty("undo");
    const input = post();
    store.create.mockRejectedValueOnce(new Error());
    await expect(service.post(input)).rejects.toThrow(Unavailable);
    await expect(service.post(input)).rejects.toThrow(Unavailable);
    await expect(restart().post({ ...input, retry: true })).rejects.toThrow(Unavailable);
    expect(store.create).toHaveBeenCalledTimes(2);
    store.create.mockRejectedValueOnce({ status: 429 });
    const limited = post();
    await expect(service.post(limited)).rejects.toThrow(RateLimited);
    expect(await service.post(limited)).toHaveProperty("undo");
  });
});

describe("月曜の週報と改善履歴", () => {
  it("期限経過を締めに使い、別週の返信を親と一緒に集計する", async () => {
    const { service, store, tick, now } = setup();
    const root = await service.post(post());
    tick(59_999);
    await service.post({ ...post(), parent: root.id });
    await service.post({ ...post(), private: true });
    tick(1);
    const cutoff = now();
    expect(report(store.rows.public, 0, cutoff)[0].updates).toHaveLength(1);
    tick(60_000);
    const next = report(store.rows.public, cutoff, now());
    expect(next[0].updates.map(row => row.kind)).toEqual(["返信"]);
    expect(next[0].topic.id).toBe(root.id);
    expect(report(store.rows.public, now(), now() + 1)).toEqual([]);
    const changes = history(store.rows.public, "2026-08");
    expect(changes.ideas).toHaveLength(1);
    expect(changes.examples).toHaveLength(1);
    expect(changes.revisions).toHaveLength(0);
    store.rows.public.push({ ...store.rows.public[0], kind: "改訂", id: "revision", target: "kick" });
    expect(history(store.rows.public, "2026-08").revisions).toHaveLength(1);
    store.rows.public[0].state = "非表示";
    expect(report(store.rows.public, 0, now())).toEqual([]);
  });
});

const snapshot: ManualSnapshot = {
  rootPageId: "root", syncedAt: "2026-08-01T00:00:00Z",
  pages: [{ id: "page", slug: "rakko", title: "ラッコ", breadcrumbs: [], headings: [], blocks: [], plainText: "背浮き" }],
};
describe("検索", () => {
  it("相談だけを判定し、言い換えを公式原文に結びつける", () => {
    expect(consultation("クロール")).toBe(false);
    expect(consultation("息継ぎでどう伝える？")).toBe(true);
    expect(officialSearch(snapshot, "仰向けが怖い")[0].page.slug).toBe("rakko");
    expect(emergencySearch("仰向けが怖い", snapshot)).toBe(false);
    for (const query of ["溺れた", "救急車を呼ぶ", "けが", "緊急", "事故"]) expect(emergencySearch(query, snapshot)).toBe(true);
    expect(safeText("山田さん")).toBe(false);
    expect(safePassage("伊藤美咲の息継ぎ")).toBe(false);
    expect(safePassage("仰向けになると力が入るとき")).toBe(true);
    expect(safePassage("息継ぎで頭が上がる子にどう伝える？")).toBe(true);
    expect(safePassage("ラッコの姿勢で、天井の模様を探してみようと声をかけたら、力が抜けました。")).toBe(true);
    expect(safeText("090-0000-0000")).toBe(false);
  });

  it("公開後60秒を経た出典だけを送信し、回答中の非表示で破棄する", async () => {
    const { service, store, tick, now } = setup();
    await service.post(post("ラッコの工夫"));
    await service.post({ ...post("ラッコの要望"), private: true });
    await service.post(post("ラッコと山田さん"));
    tick(60_000);
    await service.post(post("ラッコの新着"));
    const answer = vi.fn(async () => ({ items: [{ index: 0, text: "背浮き" }] }));
    const fresh = async () => true;
    await answerSearch(service, snapshot, "ラッコ", answer, fresh, now);
    const payload = JSON.stringify(answer.mock.calls);
    expect(payload).toContain("ラッコの工夫");
    expect(payload).not.toMatch(/要望|山田|新着|rakko/);
    await expect(answerSearch(service, snapshot, "ラッコ", async () => {
      store.rows.public[0].state = "非表示";
      return { items: [{ index: 0, text: "背浮き" }] };
    }, fresh, now)).rejects.toThrow(Unavailable);
  });
});
