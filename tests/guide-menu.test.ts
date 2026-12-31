import { describe, expect, it, vi } from "vitest";
import type { ManualPage, ManualSnapshot } from "@/src/types/manual";
import { buildPlan, catalog, courses, defaults, distance, eligibleIdeas, directFeedback, directTarget, directRecords, feedback, focusOptions, planLabel, propose, reflectionText, replaceExercise, savedPlans, settings as readSettings, validPlan, type Plan } from "@/src/lib/guide/menu";
import { dateError, dateLabel, nextOpenDay, schedule, todayJst, validDate } from "@/src/lib/guide/dates";
import { BadInput, Unavailable, type Entry } from "@/src/lib/guide/records";

function page(title: string, parentId?: string): ManualPage {
  return { title, slug: title, id: title, parentId, breadcrumbs: [], headings: [], plainText: "", blocks: [] };
}
const root = page("root");
root.blocks = [{
  id: "db", type: "child_database", title: "B業務DB", isLoaded: true,
  children: courses.map(title => ({ id: title, type: "child_page", title, pageId: title, slug: title, children: [] })),
}];
const names = {
  初級: ["顔つけ", "バタ足", "ラッコ", "クジラ", "ボビング（水中ジャンプ）", "ヘルパー無し", "初級の15m練習・記録会の準備", "自由泳ぎ"],
  中級: ["背面キック", "クロール", "潜水", "中級｜息継ぎのリズムを保つ15m", "30mクロール｜帰りも息継ぎを続ける"],
  上級: ["バタフライ", "背泳ぎ", "平泳ぎ", "ターン"],
};
const snapshot: ManualSnapshot = {
  rootPageId: root.id, syncedAt: "2026-08-01T00:00:00Z",
  pages: [root, ...courses.flatMap(course => [page(course), ...names[course].map(name => page(name, course))])],
};
const settings = { course: "中級" as const, ...defaults("中級"), group: "水曜", month: "2026-09", focus: "クロールの息継ぎ" };
const plan = buildPlan(settings, snapshot);

describe("月間案と振り返り", () => {
  it("3コースの初期値とすべての重点を、公式の見出しがなくても構成できる", () => {
    for (const course of courses) {
      expect(defaults(course)).toEqual({ people: course === "上級" ? 12 : 8, minutes: 50, count: 4 });
      for (const focus of ["", ...focusOptions[course]]) {
        const result = buildPlan({ ...settings, course, focus, ...defaults(course) }, snapshot);
        expect(validPlan(result).rounds).toHaveLength(4);
        expect(result.rounds.every(row => row[3].name === result.rounds[0][3].name)).toBe(true);
      }
    }
    expect(plan.rounds[0].map(item => item.minutes)).toEqual([5, 8, 8, 12, 7, 8, 2]);
    expect(plan.rounds[0].slice(1, 4).map(item => item.name)).toEqual(["バタ足", "背面キック", "中級｜息継ぎのリズムを保つ15m"]);
    expect(() => buildPlan({ ...settings, focus: "公式にない練習" }, snapshot)).toThrow(Unavailable);
    expect(distance).toEqual({ 初級: 90, 中級: 150, 上級: 300 });
    expect(plan.rounds[0].slice(1, 5).reduce((sum, item) => sum + item.minutes, 0)).toBe(35);
    expect(plan.rounds[0].map(item => item.name)).toMatchObject([
      "全体挨拶・シャワー・準備", "バタ足", "背面キック", "中級｜息継ぎのリズムを保つ15m", "重点の復習", "遊び・片付け", "挨拶",
    ]);
    for (const minutes of [10, 35, 40, 50, 180]) {
      const customized = buildPlan({ ...settings, count: 6, minutes, people: 7 }, snapshot);
      expect(validPlan(customized).rounds).toHaveLength(6);
    }
    for (const focus of ["潜水", "クジラ", "ヘルパー無し", "潜る練習", "呼吸停止", "息ができない"]) {
      expect(() => buildPlan({ ...settings, focus }, snapshot)).toThrow(Unavailable);
    }
  });

  it("練習が2記事だけなら、同じ記事を繰り返さず不足を伝える", () => {
    const pages = snapshot.pages.filter(item => item.parentId !== "初級" || ["バタ足", "顔つけ"].includes(item.title));
    expect(() => buildPlan({ ...settings, course: "初級", focus: "" }, { ...snapshot, pages })).toThrow("練習例が不足");
  });

  it("旧6行・空欄の評価とメモを読み取り、新規7行と混在させられる", () => {
    const old = { ...plan, minutes: 40, rounds: plan.rounds.map(row => row.slice(0, 6).map((item, i) => ({
      ...item, minutes: [4, 8, 8, 12, 4, 4][i],
    }))) };
    const value = { level: "簡単", notes: ["", ""], round: 1, scores: ["", "", "", "", "", ""] };
    const base = { state: "保存", target: "中級/水曜/2026-09", created: snapshot.syncedAt } as const;
    const records = savedPlans([
      { ...base, id: "old", kind: "案", parent: "", body: JSON.stringify(old) },
      { ...base, id: "old-note", kind: "振り返り", parent: "old", body: JSON.stringify(value) },
      { ...base, id: "new", kind: "案", parent: "", body: JSON.stringify(plan) },
    ]);
    expect(records[0].feedback).toEqual([value]);
    expect(records[1].plan.rounds[0]).toHaveLength(7);
  });

  it("同じクラスの前月だけを使い、自由記述を指導上の傾向に変換する", async () => {
    const notes = ["山田さんは短く区切ると続けられた", "板の配布に時間がかかった", "電話 09012345678"];
    const review = { round: 1, level: "難しい", status: "実施", scores: ["", "難しい", "", "", "", "", ""], notes };
    const record = (id: string, plan: Plan) => ({ id, plan, feedback: [review] });
    const generate = vi.fn(async () => ({ change: "短く区切る", reason: "難しいと感じた練習がある" }));
    const previous = { ...plan, month: "2026-08" };
    await propose(settings, [record("a", previous), record("b", { ...previous, group: "土曜" }), record("c", plan)], generate);
    const payload = JSON.stringify(generate.mock.calls);
    expect(payload).toContain("短い区間に分ける");
    expect(payload).toContain("用具の準備や配布");
    expect(payload).not.toMatch(/山田|電話|090|土曜|水曜|2026|配布に時間/);
    expect(payload.match(/短い区間/g)).toHaveLength(1);
    expect(await propose({ ...settings, group: "" }, [record("a", previous)], generate)).toBeNull();
    expect(await propose(settings, [record("c", plan)], generate)).toBeNull();
  });

  it("単独記録は実施日・コース・任意のクラス名で識別し、同じクラスの翌月だけに反映する", async () => {
    const review = directFeedback({
      course: "中級", group: " 水曜 ", date: "2026-08-31", status: "実施", level: "難しい",
      notes: ["短く区切る", "板をまとめて準備", "声かけ"],
    });
    const row: Entry = {
      id: "direct", parent: "", target: directTarget(review), body: JSON.stringify(review),
      kind: "振り返り", state: "保存", created: "2026-09-01T00:00:00Z",
    };
    const direct = directRecords([row, { ...row, id: "hidden", state: "非表示" },
      { ...row, id: "legacy", body: JSON.stringify({ round: 1 }) }]);
    expect(direct).toEqual([review]);
    expect(savedPlans([row])).toEqual([]);
    const generate = vi.fn(async () => ({ change: "短く区切る", reason: "難しいと感じた練習がある" }));
    expect(await propose(settings, [], generate, direct)).toMatchObject({ change: "短く区切る" });
    expect(JSON.stringify(generate.mock.calls)).toContain("短い区間に分ける");
    expect(JSON.stringify(generate.mock.calls)).not.toMatch(/2026|水曜|板をまとめて準備/);
    for (const options of [{ ...settings, group: "" }, { ...settings, group: "土曜" },
      { ...settings, course: "初級" as const }, { ...settings, month: "2026-10" }]) {
      expect(await propose(options, [], generate, direct)).toBeNull();
    }
    expect(generate).toHaveBeenCalledTimes(1);
    expect(directRecords([{ ...row, target: "中級/土曜/2026-08" }, { ...row, body: "{" }, row])).toEqual([review]);
  });

  it("クラス未指定やチャレンジを受け付け、存在しない日付と月間案の情報は拒否する", () => {
    const fields = { course: "チャレンジ", status: "未実施", level: "簡単", date: "2024-02-29", notes: ["", "", ""] };
    expect(directFeedback(fields).group).toBe("");
    for (const value of [
      { date: "2026-02-29" }, { date: "2026-04-31" }, { date: "2026-05-1" }, { date: "2099-12-31" },
      { course: "別の級" }, { status: "不明" }, { level: "不明" }, { notes: [""] }, { group: "あ".repeat(41) },
      { round: 1 }, { id: "plan" }, { scores: [] },
    ]) expect(() => directFeedback({ ...fields, ...value })).toThrow(BadInput);
  });

  it("版と対象回を照合し、共有しても記録自体は残す", () => {
    const row: Entry = { id: "v1", kind: "案", state: "保存", parent: "", target: "中級/水曜/2026-09", body: JSON.stringify(plan), created: snapshot.syncedAt };
    const review = { round: 2, status: "一部実施", level: "難しい", scores: ["", "", "", "", "", "", ""], notes: ["短い区間に分けた", "声かけを工夫", ""] };
    const saved = savedPlans([row, { ...row, id: "v2" }, { ...row, id: "feedback", kind: "振り返り", parent: "v1", body: JSON.stringify(review) }]);
    expect(saved[0].feedback).toEqual([review]);
    expect(JSON.stringify(saved[0].feedback[0])).toBe(JSON.stringify(review));
    expect(saved[1].feedback).toEqual([]);
    expect(() => feedback({ ...review, round: 5 }, plan)).toThrow(BadInput);
  });

  it("営業日を同曜日で4回選び、休館と年始を飛ばす", () => {
    const friday = schedule("2027-01-08", 4, "金曜18時");
    expect(friday.dates).toEqual(["2027-01-08", "2027-01-15", "2027-01-22", "2027-01-29"]);
    expect(dateLabel(friday.dates[0])).toBe("2027年1月8日（金）");
    const tuesday = schedule("2027-03-16", 4, "火曜15時");
    expect(tuesday.dates).toEqual(["2027-03-16", "2027-03-23", "2027-04-06", "2027-04-13"]);
    expect(tuesday.skipped).toEqual([{ date: "2027-03-30", reason: "月末休館" }]);
    expect(schedule("2026-12-25", 4, "金曜18時").skipped).toEqual([{ date: "2027-01-01", reason: "年始休館" }]);
    expect(nextOpenDay("2026-12-25", "金曜18時")).toBe("2026-12-25");
    expect(nextOpenDay("2026-12-26", "金曜18時")).toBe("2027-01-08");
    expect(nextOpenDay("2027-01-01", "日曜17時")).toBe("2027-01-10");
    expect(dateError("2027-01-07")).toContain("木曜");
    expect(dateError("2026-01-29")).toContain("木曜");
    expect(dateError("2027-01-30")).toBe("");
    expect(dateError("2027-01-31")).toBe("");
    expect(dateError("2027-01-08", "火曜18時")).toContain("火曜");
    expect(dateError("2028-02-29")).toContain("月末");
    expect(validDate("2028-02-29")).toBe(true);
    expect(validDate("2027-02-29")).toBe(false);
    expect(schedule("2099-12-28", 4, "").error).toBeTruthy();
  });

  it("1回分の日付は日本時間の当日を基準に実在日と対象月を照合する", () => {
    const now = vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-11-30T15:00:00Z"));
    try {
      expect(todayJst()).toBe("2026-12-01");
    } finally {
      now.mockRestore();
    }
    const input = { ...settings, count: 1, month: "2024-02", date: "2024-02-28" };
    const single = validPlan(buildPlan(readSettings(input), snapshot));
    expect(single.date).toBe("2024-02-28");
    expect(single.dates).toEqual(["2024-02-28"]);
    const legacySingle = { ...single, date: "2024-02-29", dates: undefined };
    expect(validPlan(legacySingle)).toEqual(legacySingle);
    expect(planLabel(single)).toContain("2024年2月28日（水） ・ 1回分");
    for (const change of [{ date: "2024-02-30" }, { date: "2024-03-01" }, { date: null }, { count: 2 }]) {
      expect(() => readSettings({ ...input, ...change })).toThrow(BadInput);
    }
    for (let count = 1; count <= 12; count++) {
      const legacy = validPlan(buildPlan({ ...settings, count }, snapshot));
      expect(legacy.rounds).toHaveLength(count);
      expect(planLabel(legacy)).toContain("2026年9月 ・ " + count + "回分");
    }
  });

  it("新旧の振り返りを同時に読み、実施状況を補わず翌月に活用する", async () => {
    const single = buildPlan({ ...settings, count: 1, month: "2026-08", date: "2026-08-26" }, snapshot);
    const old = buildPlan({ ...settings, count: 12, month: "2026-08" }, snapshot);
    const notes = ["短く区切った", "見本を見せた", "声かけを工夫"];
    const value = { level: "難しい", notes, round: 1, scores: ["", "簡単", "", "", "", "", ""] };
    const legacy = { ...value, round: 12, status: "一部実施" };
    const base = { state: "保存", target: "中級/水曜/2026-08", created: snapshot.syncedAt } as const;
    const rows: Entry[] = [
      { ...base, id: "one", parent: "", kind: "案", body: JSON.stringify(single) },
      { ...base, id: "old", parent: "", kind: "案", body: JSON.stringify(old) },
      { ...base, id: "new-note", parent: "one", kind: "振り返り", body: JSON.stringify(value) },
      { ...base, id: "old-note", parent: "old", kind: "振り返り", body: JSON.stringify(legacy) },
    ];
    const original = JSON.stringify(rows);
    const saved = savedPlans(rows);
    expect(saved[0].feedback[0]).toEqual(value);
    expect(saved[0].feedback[0]).not.toHaveProperty("status");
    expect(saved[1].feedback[0]).toEqual(legacy);
    expect(JSON.stringify(rows)).toBe(original);
    const direct = directFeedback({ ...settings, date: "2026-08-26", level: "簡単", notes });
    expect(direct).not.toHaveProperty("status");
    const directRows = [direct, { ...direct, status: "実施" }].map((item, i) => ({
      ...base, id: String(i), parent: "", kind: "振り返り" as const, body: JSON.stringify(item),
    }));
    expect(directRecords(directRows)).toEqual([direct, { ...direct, status: "実施" }]);
    for (const body of [reflectionText(value, single), reflectionText(direct)]) {
      expect(body).not.toMatch(/実施|水曜|2026|第1回|undefined/);
      for (const note of notes) expect(body).toContain(note);
    }
    expect(reflectionText(legacy, old)).toContain("一部実施");
    const generate = vi.fn(async () => ({ change: "短く区切る", reason: "練習の難度を調整する" }));
    await propose(settings, saved, generate, directRecords(directRows));
    const payload = JSON.stringify(generate.mock.calls);
    expect(payload).toContain("一部実施");
    expect(payload).toContain("短い区間に分ける");
    expect(payload).toContain("見本の提示");
    expect(payload).toContain("声かけの工夫");
    expect(payload).not.toMatch(/2026|水曜|短く区切った/);
    expect(payload.match(/"level"/g)).toHaveLength(4);
  });

  it("予定月と異なる実施月を使い、旧3欄と新2欄の記録を保つ", async () => {
    const input = { ...settings, month: "2026-03", date: "2026-03-17", group: "火曜15時" };
    const actual = buildPlan(input, snapshot);
    expect(actual.dates).toEqual(["2026-03-17", "2026-03-24", "2026-04-07", "2026-04-14"]);
    expect(() => validPlan({ ...actual, dates: ["2026-03-17", "2026-03-24", "2026-03-31", "2026-04-07"] })).toThrow(BadInput);
    const value = { round: 3, date: "2026-04-08", level: "難しい", scores: ["", "簡単", "", "", "", "", ""], notes: ["短く区切った", "声かけ"] };
    const legacy = { ...value, date: undefined, round: 1, status: "実施", notes: ["", "", "見本の提示"] };
    const base = { state: "保存", target: "中級/火曜15時/2026-03", created: snapshot.syncedAt } as const;
    const rows: Entry[] = [
      { ...base, id: "first", parent: "", kind: "案", body: JSON.stringify(actual) },
      { ...base, id: "old", parent: "", kind: "案", body: JSON.stringify({ ...plan, month: input.month, group: input.group }) },
      { ...base, id: "new", parent: "first", kind: "振り返り", body: JSON.stringify(value) },
      { ...base, id: "legacy", parent: "old", kind: "振り返り", body: JSON.stringify(legacy) },
    ];
    const saved = savedPlans(rows);
    expect(saved[0].feedback[0]).toEqual(value);
    expect(saved[1].plan.dates).toBeUndefined();
    expect(saved[1].feedback[0].notes).toEqual(legacy.notes);
    expect(reflectionText(value, actual)).not.toMatch(/火曜|2026|4月|次の担当者/);
    expect(reflectionText(legacy, plan)).toContain("次の担当者へのメモ");
    const generate = vi.fn(async () => ({ change: "短く区切る", reason: "難しいと感じた練習がある" }));
    await propose({ ...input, month: "2026-05" }, saved, generate);
    expect(JSON.stringify(generate.mock.calls)).toContain("短い区間に分ける");
    expect(JSON.stringify(generate.mock.calls)).not.toMatch(/2026|火曜|見本|声かけ$/);
    generate.mockClear();
    await propose({ ...input, month: "2026-04" }, saved, generate);
    expect(JSON.stringify(generate.mock.calls)).toContain("見本の提示");
    expect(JSON.stringify(generate.mock.calls)).not.toContain("短い区間に分ける");
    expect(await propose({ ...input, month: "2026-05", group: "火曜18時" }, saved, generate)).toBeNull();
    expect(await propose({ ...input, month: "2026-05", course: "初級" }, saved, generate)).toBeNull();
  });

  it("記事1件から練習1件を選び、原本の観察・声かけ・工夫・発展・安全だけを示す", () => {
    const richText = (text: string) => [{ text, style: { bold: false, italic: false, underline: false, strikethrough: false, code: false, color: "default" } }];
    const heading = (text: string) => ({ type: "heading_2" as const, id: text, richText: richText(text), isToggleable: false, children: [] });
    const paragraph = (text: string) => ({ type: "paragraph" as const, id: text, richText: richText(text), children: [] });
    const article = { ...page("クロール", "中級"), headings: [{ id: "kick", level: 2 as const, text: "クロールのキック" }],
      blocks: [
        heading("指導のポイント"),
        { ...paragraph("腕を回す。\n前の手が沈むのはいつか。"), type: "callout" as const, icon: "👀" },
        heading("こんなときは？"),
        paragraph("腕の動きを見る"),
        { ...paragraph("頭が上がる"), type: "heading_3" as const, isToggleable: true, children: [paragraph("「頭を下げよう」")] },
        { ...paragraph("顔を横に向けると手が沈む"), type: "heading_3" as const, isToggleable: true, children: [paragraph("スローモーションクロール"), paragraph("「横を向いてみよう」")] },
        heading("練習のバリエーション"), paragraph("難しいときは、区切りを短くする。"), paragraph("できるようになったら、リズムを保つ。"),
        heading("安全上の注意"), paragraph("子どもの様子を確認する。"),
      ] };
    const pages = snapshot.pages.map(item => item.title === article.title ? article : item);
    const options = { ...settings, focus: "息継ぎで前の手が沈む" };
    const selected = buildPlan(options, { ...snapshot, pages }).rounds[0][3];
    expect(selected.name).toBe("クロール");
    expect(selected.guidance?.map(hint => hint.label)).toEqual(["観察", "声かけ", "難しいときは", "発展", "安全"]);
    expect(selected.guidance?.[0].text).toBe("前の手が沈むのはいつか。");
    expect(selected.guidance?.[1].text).toBe("「横を向いてみよう」");
    expect(selected.guidance?.[2].text).toBe("区切りを短くする。");
    expect(selected.guidance?.[3].text).toBe("リズムを保つ。");
    expect(catalog({ ...snapshot, pages }, options).map(item => item.name)).not.toContain("クロールのキック");
    for (const course of courses) {
      expect(JSON.stringify(catalog(snapshot, { ...settings, course }))).not.toMatch(/潜水|クジラ|ヘルパー無し/);
    }
  });

  it("要確認の練習をスタッフの候補とAI提案から除外する", async () => {
    const post = { kind: "投稿", target: "ideas", created: snapshot.syncedAt, parent: "", reactions: 0, liked: false, id: "test" } as const;
    expect(eligibleIdeas([{ ...post, body: "クジラの練習" }], Date.now())).toEqual([]);
    const generate = vi.fn(async () => ({ index: 0, minutes: 8, note: "クジラを試す" }));
    await expect(replaceExercise(plan, 1, 1, "別の練習", snapshot, [], generate)).rejects.toThrow(Unavailable);
    expect(JSON.stringify(generate.mock.calls)).not.toMatch(/潜水|クジラ|ヘルパー無し/);
  });

  it("時間・用具・重点・カテゴリを検証して一つだけ変える", async () => {
    const swap = (minutes: number, note: string) => replaceExercise(plan, 1, 1, "用具なし", snapshot, [],
      async () => ({ index: 0, minutes, note }));
    const adjusted = await swap(8, "短い距離で繰り返す");
    expect(adjusted.rounds[0][1]).not.toEqual(plan.rounds[0][1]);
    expect(adjusted.rounds[0].slice(2)).toEqual(plan.rounds[0].slice(2));
    expect(adjusted.rounds.slice(1)).toEqual(plan.rounds.slice(1));
    expect(adjusted.focus).toEqual(plan.focus);
    await expect(swap(9, "短い距離で繰り返す")).rejects.toThrow(Unavailable);
    await expect(swap(8, "板を使う")).rejects.toThrow(Unavailable);
    await expect(replaceExercise(plan, 1, 1, "簡単に", snapshot, [], async () => { throw new Error(); })).rejects.toThrow();
    expect(plan.rounds[0][1].name).toBe("バタ足");
    const different = await replaceExercise(plan, 1, 3, "別の練習", snapshot, [], async () => ({
      index: 0, minutes: 12, note: "クロールで息継ぎのリズムを保ちます。",
    }));
    expect(different.rounds[0][3].name).toBe("30mクロール｜帰りも息継ぎを続ける");
    expect(different.focus).toBe(plan.focus);
    expect(different.rounds[0][4].href).toBe(different.rounds[0][3].href);
    expect(different.rounds[0][4].href).not.toBe(plan.rounds[0][4].href);
    const crawl = buildPlan({ ...settings, focus: "クロール" }, snapshot);
    const generate = vi.fn(async () => ({ index: 0, minutes: 8, note: "短く区切る" }));
    const next = await replaceExercise(crawl, 1, 1, "別の練習", snapshot, [], generate);
    expect(new Set(next.rounds[0].slice(1, 4).map(item => item.href)).size).toBe(3);
    expect(JSON.stringify(generate.mock.calls)).not.toContain("背面キック");
  });
});
