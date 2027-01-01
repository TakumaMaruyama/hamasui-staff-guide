import { randomUUID } from "node:crypto";
import { describe, it, expect, vi } from "vitest";
import type { GuideStore } from "@/src/lib/guide/notion";
import { GuideService, RateLimited, NotAttempted } from "@/src/lib/guide/service";
import { history, report, BadInput, Expired, Unavailable, type Destination, type Entry } from "@/src/lib/guide/records";
import { answerSearch } from "@/src/lib/guide/ai";
import { officialSearch, safeText, safePassage, consultation, emergencySearch } from "@/src/lib/guide/search";
import { directFeedback, directRecords, type Plan, type Feedback } from "@/src/lib/guide/menu";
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

describe("振り返りの自動共有", () => {
  const plan: Plan = {
    course: "初級", group: "水曜のクラス", month: "2026-08", minutes: 40, people: 8, count: 1, focus: "顔つけ",
    rounds: [["開始確認", "顔つけ", "バタ足", "ラッコ", "重点の復習", "振り返り"].map(name => ({ name, category: "練習", minutes: 5, href: "" }))],
  };
  const feedback: Feedback = { round: 1, status: "実施", level: "難しい", scores: ["", "簡単", "難しい", "", "", ""], notes: ["", "", ""] };
  const save = (service: GuideService, key: string, value = feedback, retry = false, retryPublication = false) =>
    service.saveReflection(key, { planId: "plan-id", plan, value }, retry, retryPublication);

  it("直接入力は案を作らず全メモを匿名共有し、取消後も記録を見返せる", async () => {
    const { service, store, restart } = setup();
    const key = randomUUID();
    const value = directFeedback({ course: "初級", group: "木曜 17時", date: "2026-08-22",
      status: "一部実施", level: "難しい", notes: ["短く区切った", "水の中で見本を見せた", "声かけを続ける"] });
    const [first] = await Promise.all([service.saveReflection(key, { value }, false, false),
      service.saveReflection(key, { value }, false, false)]);
    expect(store.rows.class).toHaveLength(1);
    expect(store.rows.class[0]).toMatchObject({ kind: "振り返り", parent: "", target: "初級/木曜 17時/2026-08" });
    expect(directRecords(store.rows.class)).toEqual([value]);
    expect(await restart().saveReflection(key, { value }, true, false)).toEqual(first);
    expect(store.rows.public).toHaveLength(1);
    const posts = await service.posts("");
    expect(posts[0].body).toContain("一部実施");
    expect(posts[0].body).toContain("難しい");
    for (const note of value.notes) expect(posts[0].body).toContain(note);
    expect(posts[0].body).not.toMatch(/木曜|17時|2026|第\d回/);
    await service.cancel({ ...first, key });
    expect(await service.posts("")).toEqual([]);
    expect(directRecords(store.rows.class)).toEqual([value]);
  });

  it("メモなしでも評価を共有し、取消後もクラス記録を残して同じキーで復活させない", async () => {
    const { service, store, restart, tick } = setup();
    const key = randomUUID();
    const [first] = await Promise.all([save(service, key), save(service, key)]);
    expect(first.published).toBe(true);
    expect(store.rows.class).toHaveLength(1);
    const posts = await service.posts("");
    expect(posts).toHaveLength(1);
    expect(posts[0].body).toContain("顔つけ 簡単");
    expect(posts[0].body).toContain("バタ足 難しい");
    expect(posts[0].body).not.toMatch(/水曜|plan-id|2026/);
    expect(posts[0].target).toBe("reflection");
    await service.post({ ...post(), parent: posts[0].id });
    tick(59_000);
    await service.cancel({ ...first, key });
    await expect(save(restart(), key, feedback, true)).rejects.toThrow(BadInput);
    expect(await service.posts("")).toEqual([]);
    expect(store.rows.class).toHaveLength(1);
    expect(store.rows.class[0].state).toBe("保存");
  });

  it("全メモを省略せず掲載し、通常投稿の上限と内部の対象を保護する", async () => {
    const { service } = setup();
    const notes = ["あ".repeat(600), "い".repeat(600), "う".repeat(600)];
    await save(service, randomUUID(), { ...feedback, notes });
    const body = (await service.posts(""))[0].body;
    for (const note of notes) expect(body).toContain(note);
    await expect(service.post(post(body))).rejects.toThrow(BadInput);
    await expect(service.post({ ...post(), target: "reflection" })).rejects.toThrow(BadInput);
  });

  it("公開だけが失敗したら同じキーで再試行し、両方を一度だけ保存する", async () => {
    const { service, store, restart } = setup();
    const key = randomUUID();
    const create = store.create.getMockImplementation()!;
    store.create.mockImplementationOnce(create).mockRejectedValueOnce({ status: 429 });
    expect(await save(service, key)).toEqual({ published: false, retryPublication: true });
    expect(store.rows.class).toHaveLength(1);
    expect(await service.posts("")).toEqual([]);
    expect((await save(restart(), key, feedback, true, true)).published).toBe(true);
    expect((await save(restart(), key, feedback, true)).published).toBe(true);
    expect(store.rows.class).toHaveLength(1);
    expect(store.rows.public).toHaveLength(1);
  });

  it("クラスの照合に失敗したら作成前の失敗として同じキーでやり直せる", async () => {
    const { service, store } = setup();
    const key = randomUUID();
    store.find.mockRejectedValueOnce({ status: 503 });
    await expect(save(service, key)).rejects.toThrow(NotAttempted);
    expect(store.create).not.toHaveBeenCalled();
    expect((await save(service, key)).published).toBe(true);
    expect(store.rows.class).toHaveLength(1);
    expect(store.rows.public).toHaveLength(1);
  });

  it("公開側の照合に失敗したら保存済みの記録を使い、公開だけをやり直せる", async () => {
    const { service, store, restart } = setup();
    const key = randomUUID();
    store.find.mockResolvedValueOnce(undefined).mockRejectedValueOnce({ status: 503 });
    expect(await save(service, key)).toEqual({ published: false, retryPublication: true });
    expect((await save(restart(), key, feedback, true, true)).published).toBe(true);
    expect(store.rows.class).toHaveLength(1);
    expect(store.rows.public).toHaveLength(1);
  });

  it("429の直後に照合が失敗しても、同じキーで再試行できる", async () => {
    const { service, store } = setup();
    const key = randomUUID();
    store.create.mockRejectedValueOnce({ status: 429 });
    store.find.mockResolvedValueOnce(undefined).mockRejectedValueOnce({ status: 503 });
    await expect(save(service, key)).rejects.toThrow(RateLimited);
    expect((await save(service, key)).published).toBe(true);
    expect(store.rows.class).toHaveLength(1);
    expect(store.rows.public).toHaveLength(1);
    const other = randomUUID();
    store.create.mockImplementationOnce(store.create.getMockImplementation()!).mockRejectedValueOnce({ status: 429 });
    store.find.mockResolvedValueOnce(undefined).mockResolvedValueOnce(undefined).mockRejectedValueOnce({ status: 503 });
    expect(await save(service, other)).toEqual({ published: false, retryPublication: true });
    expect((await save(service, other, feedback, true, true)).published).toBe(true);
    expect(store.rows.class).toHaveLength(2);
    expect(store.rows.public).toHaveLength(2);
  });

  it("応答の消失後は保存内容を照合し、未確認の書き込みを重ねない", async () => {
    const { service, store, restart } = setup();
    const key = randomUUID();
    const create = store.create.getMockImplementation()!;
    store.create.mockImplementationOnce(create).mockRejectedValueOnce(new Error());
    expect(await save(service, key)).toEqual({ published: false, retryPublication: false });
    expect(await save(restart(), key, feedback, true)).toEqual({ published: false, retryPublication: false });
    expect(store.create).toHaveBeenCalledTimes(2);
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

  it("呼吸の言い換えで緊急判定せず、症状や緊急語を優先する", async () => {
    const pages = [
      { ...snapshot.pages[0], id: "emergency", title: "緊急時対応", plainText: "呼吸を確認する" },
      { ...snapshot.pages[0], id: "crawl", title: "クロール", plainText: "前の手が沈むのはいつか。息継ぎを確認する" },
    ];
    const manual = { ...snapshot, pages };
    const query = "息継ぎで前の手が沈む";
    expect(emergencySearch(query, manual)).toBe(false);
    expect(officialSearch(manual, query).map(row => row.page.title)).toEqual(["クロール"]);
    expect(emergencySearch("息継ぎができない", manual)).toBe(false);
    const { service, store } = setup();
    const generate = vi.fn();
    for (const text of ["息ができない", "呼吸ができない", "潜水中に意識がない", "クジラで呼吸停止", "災害時"]) {
      expect(emergencySearch(text, manual)).toBe(true);
      expect(await answerSearch(service, manual, text, generate, async () => true)).toEqual([]);
    }
    expect(generate).not.toHaveBeenCalled();
    expect(store.list).not.toHaveBeenCalled();
  });

  it("症状の検索では泳法を、距離や目的を指定した検索では該当の練習を優先する", () => {
    const crawl = "クロール";
    const distance = "30mクロール｜帰りも息継ぎを続ける";
    const pages = [distance, crawl, "緊急時対応", "初級コース"].map(title => ({
      ...snapshot.pages[0], title, id: title, plainText: "",
      headings: (title === crawl ? ["顔を横に向けたときに沈む", "反対の腕を回すと、前の手も動く"]
        : title === "初級コース" ? ["中級コースへの昇級基準"] : [])
        .map((text, index) => ({ id: String(index), level: 3 as const, text })),
    }));
    for (const query of ["息継ぎで前の手が沈む", "顔を横に向けると頭が上がる", "前の腕が動く"]) {
      expect(officialSearch({ ...snapshot, pages }, query)[0]?.page.title).toBe(crawl);
    }
    for (const query of ["30mクロール", "30mで前の手が沈む", "帰りまで泳げない"]) {
      expect(officialSearch({ ...snapshot, pages }, query)[0]?.page.title).toBe(distance);
    }
    expect(officialSearch({ ...snapshot, pages }, "中級への進級基準")[0]?.page.title).toBe("初級コース");
    expect(officialSearch({ ...snapshot, pages }, "息継ぎで119番")[0]?.page.title).toBe("緊急時対応");
  });

  it("現場の言い回しと進級・昇級の表記ゆれから公式記事を探す", () => {
    const cases = [
      ["帰りまで泳げない", "30mクロール｜帰りも息継ぎを続ける"],
      ["足の甲で蹴る", "平泳ぎ"],
      ["レッスンがマンネリ", "指導ネタで困ったときは"],
      ["保護者から苦情", "保護者対応の基本"],
      ["今日初めて出勤", "新人スタッフ｜初日の流れ"],
      ["119番", "緊急時対応"], ["110番", "緊急時対応"],
      ["中級への進級基準", "初級コース"],
      ["15mの後半", "中級｜息継ぎのリズムを保つ15m"],
    ];
    const pages = [...new Set(cases.map(row => row[1]))].map(title => ({
      ...snapshot.pages[0], title, id: title, plainText: title.includes("15m") ? "後半に疲れてしまう" : "",
      headings: title === "初級コース" ? [{ text: "中級コースへの昇級基準", level: 2 as const, id: "criterion" }] : [],
    }));
    for (const [query, title] of cases) {
      expect(officialSearch({ ...snapshot, pages }, query)[0]?.page.title).toBe(title);
    }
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
