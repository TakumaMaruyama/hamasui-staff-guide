import { practiceAnchors, practiceCoverage, practiceMethods, practiceCount, sharedPractices } from "@/src/lib/guide/practice-methods";
import { coachingCourses } from "@/src/lib/manuals/field-navigation";
import { officialSearch } from "@/src/lib/guide/search";
import { richTextFromNotion } from "@/src/lib/notion/transform";
import { describe, expect, it, vi } from "vitest";
import { manualIndex } from "@/src/lib/notion/initial-manual";
import type { ManualPage, ManualSnapshot } from "@/src/types/manual";
import { buildPlan, practiceSafety, reviewMinutes, catalog, courses, defaults, distance, eligibleIdeas, directFeedback, directTarget, directRecords, feedback, focusOptions, planLabel, propose, reflectionText, replaceExercise, savedPlans, settings as readSettings, validPlan, type Plan } from "@/src/lib/guide/menu";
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
  上級: ["バタフライ", "背泳ぎ", "平泳ぎ", "ターン", "十二泳法"],
};
const snapshot: ManualSnapshot = {
  rootPageId: root.id, syncedAt: "2026-08-01T00:00:00Z",
  pages: [root, ...courses.flatMap(course => [page(course), ...names[course].map(name => {
    const item = page(name, course);
    if (["潜水", "クジラ"].includes(name)) item.headings = [{ id: "safety", level: 2, text: "安全上の注意" }];
    return item;
  })])],
};
const settings = { course: "中級" as const, ...defaults("中級"), group: "水曜", month: "2026-09", focus: "クロールの息継ぎ" };
const plan = buildPlan(settings, snapshot);

describe("公式記事の練習例", () => {
  const published = {
    ...snapshot, pages: snapshot.pages.map(item => {
      const methods = practiceMethods.find(([title]) => title === item.title)?.[2];
      if (!methods) return item;
      const children = methods.map(([cue, text], index) => ({
        id: item.title.length + "-" + index, type: "numbered_list_item" as const,
        richText: richTextFromNotion([{ plain_text: cue, annotations: { bold: true } }, { plain_text: "　" + text }]),
        children: [],
      }));
      return { ...item, blocks: [{
        id: "practice", type: "toggle" as const, children,
        richText: richTextFromNotion([{ plain_text: `メニューで使える練習例（${methods.length}通り）` }]),
      }] };
    }),
  };

  it("14記事の47件を照合し、共通練習を各コースに一度だけ含める", () => {
    expect(practiceCoverage(published)).toEqual({ matched: 47, missing: 0, changed: 0 });
    const { courses } = coachingCourses(published);
    expect(courses.slice(0, 3).map(course => practiceCount(courses, course))).toEqual([18, 22, 19]);
    expect(sharedPractices(courses, courses[1]).map(page => page.title)).toEqual(["バタ足"]);
    expect(sharedPractices(courses, courses[2]).map(page => page.title)).toEqual(["クロール", "潜水"]);
    const withoutSafety = { ...published, pages: published.pages.map(page =>
      page.title === "潜水" ? { ...page, headings: [] } : page) };
    const adjusted = coachingCourses(withoutSafety).courses;
    expect(adjusted.slice(0, 3).map(course => practiceCount(adjusted, course))).toEqual([18, 19, 16]);
  });

  it("本文のない起動時にも全練習名と表記揺れから記事の項目に移動できる", () => {
    for (const snap of [published, manualIndex(published)]) {
      for (const [title, , methods] of practiceMethods) {
        const page = snap.pages.find(page => page.title === title)!;
        for (const [index, [cue]] of methods.entries()) {
          const results = officialSearch(snap, cue);
          const entry = results.find(item => item.page.id === page.id)!;
          expect(entry.targetAnchorId).toBe(practiceAnchors(page)![index]);
          expect(results.filter(item => item.page.id === page.id)).toHaveLength(1);
        }
      }
      for (const [query, title] of [["腰掛けキック", "バタ足"], ["さいどきっく", "バタ足"],
        ["片腕クロール", "クロール"], ["踵ジャンプ", "平泳ぎ"], ["ビート板キック", "バタ足"]]) {
        expect(officialSearch(snap, query)[0]).toMatchObject({ page: { title }, targetAnchorId: expect.stringMatching(/^block-/) });
      }
      const toys = officialSearch(snap, "おもちゃ").slice(0, 2);
      expect(toys.map(item => item.page.title).sort()).toEqual(["バタ足", "顔つけ"]);
      expect(toys.every(item => item.targetAnchorId)).toBe(true);
      const emergency = { ...snap, pages: [...snap.pages, page("緊急時対応")] };
      expect(officialSearch(emergency, "片手クロールで119番")[0].page.title).toBe("緊急時対応");
    }
  });

  it("記事の説明が変わった項目だけを記事リンクに戻し、他の練習と保存形式を維持する", () => {
    const modified = structuredClone(published);
    const item = modified.pages.find(page => page.title === "バタ足")!;
    const entry = item.blocks[0].children[0];
    if (entry.type !== "numbered_list_item") throw new Error();
    entry.richText[1].text += "補足";
    expect(practiceCoverage(modified)).toEqual({ matched: 46, missing: 0, changed: 1 });
    expect(officialSearch(modified, "板キック")[0].targetAnchorId).toBeUndefined();
    expect(officialSearch(modified, "腰かけキック")[0].targetAnchorId).toBeTruthy();
    const input = { ...settings, course: "初級" as const, count: 1, focus: "バタ足" };
    const rounds = Array.from({ length: 5 }, (_, variant) => {
      const plan = validPlan(buildPlan(input, modified, undefined, undefined, variant));
      return plan.rounds[0].find(item => item.focus)!;
    });
    expect(rounds.filter(item => !item.practiceAnchor)).toHaveLength(1);
    expect(rounds.every(item => item.href === "/manual/" + encodeURIComponent("バタ足"))).toBe(true);
  });
});

describe("月間案と振り返り", () => {
  it("3コースの初期値とすべての重点を、公式の見出しがなくても構成できる", () => {
    for (const course of courses) {
      expect(defaults(course)).toEqual({ people: course === "上級" ? 12 : 8, minutes: 50, count: 4 });
      for (const focus of ["", ...focusOptions[course]]) {
        const result = buildPlan({ ...settings, course, focus, ...defaults(course) }, snapshot);
        expect(validPlan(result).rounds).toHaveLength(4);
        const labels = result.rounds.map(row => row.find(item => item.focus)?.focusLabel);
        if (focus) expect(labels).toEqual([focus, focus, focus, focus]);
        else {
          expect(labels[0]).toBe(labels[1]);
          expect(labels[2]).toBe(labels[3]);
          expect(labels[0]).not.toBe(labels[2]);
        }
      }
    }
    expect(plan.rounds[0].find(item => item.focus)?.name).toEqual("中級｜息継ぎのリズムを保つ15m");
    expect(() => buildPlan({ ...settings, focus: "公式にない練習" }, snapshot)).toThrow(Unavailable);
    expect(distance).toEqual({ 初級: 90, 中級: 150, 上級: 300 });
    expect(plan.rounds[0].slice(1, 5).reduce((sum, item) => sum + item.minutes, 0)).toBe(35);
    for (const row of plan.rounds) {
      expect(row.map(item => item.minutes).sort((a, b) => a - b)).toEqual([2, 5, 7, 8, 8, 8, 12]);
      expect(row.slice(1, 5).filter(item => item.name === "自由泳ぎ")).toHaveLength(1);
      expect(row[0].name).toBe("全体挨拶・シャワー・準備");
      expect(row[5].name).toBe("遊び・片付け");
      expect(row[6].name).toBe("挨拶");
    }
    for (const minutes of [10, 35, 40, 50, 180]) {
      const customized = buildPlan({ ...settings, count: 6, minutes, people: 7 }, snapshot);
      expect(validPlan(customized).rounds).toHaveLength(6);
    }
    for (const focus of ["クジラ", "潜水で息止め", "ヘルパー無し", "潜る練習", "呼吸停止", "息ができない"]) {
      expect(() => buildPlan({ ...settings, focus }, snapshot)).toThrow(Unavailable);
    }
  });

  it("同じ条件を再現し、別案・週・月で練習を変え、自由泳ぎを全回に入れる", () => {
    const manual = snapshot;
    const combinations = new Set<string>();
    for (const course of courses) {
      const auto = { ...settings, course, focus: "", group: "", date: "2026-09-02" };
      const selected = new Set<string>();
      const positions = new Set<number>();
      for (const count of [1, 4]) {
        const input = { ...auto, count };
        const initial = buildPlan(input, manual);
        expect(buildPlan(input, manual)).toEqual(initial);
        let previous = initial;
        for (let variant = 0; variant < 16; variant++) {
          const result = validPlan(buildPlan(input, manual, undefined, undefined, variant));
          expect(result.dates).toEqual(initial.dates);
          if (variant) expect(result.rounds).not.toEqual(previous.rounds);
          previous = result;
          for (const row of result.rounds) {
            const free = row.findIndex(item => item.name === "自由泳ぎ");
            positions.add(free);
            expect(row.filter(item => item.name === "自由泳ぎ")).toHaveLength(1);
            expect(row.slice(1, 5).reduce((sum, item) => sum + item.minutes, 0)).toBe(35);
            expect(row[0].minutes).toBe(5);
            expect(row[5].minutes).toBe(8);
            expect(row[6].minutes).toBe(2);
            expect(new Set(row.slice(1, 5).map(item => item.href)).size).toBe(4);
            for (const item of row) {
              selected.add(item.name);
              if (item.name.startsWith("十二泳法")) combinations.add(item.name);
              if (practiceSafety(item.name)) {
                expect(item.name).toBe(course === "初級" ? "クジラ" : "潜水");
                expect(practiceSafety(item.name)?.check).toContain("一人ずつ");
                expect(practiceSafety(item.name)?.alternative).toContain("水");
              }
            }
          }
          if (count === 4) {
            const labels = result.rounds.map(row => row.find(item => item.focus)?.focusLabel);
            expect(labels[0]).toBe(labels[1]);
            expect(labels[2]).toBe(labels[3]);
            expect(labels[0]).not.toBe(labels[2]);
          }
        }
        for (const date of ["2026-09-09", "2026-10-07"]) {
          const next = buildPlan({ ...input, date, month: date.slice(0, 7) }, manual);
          expect(next.rounds).not.toEqual(initial.rounds);
        }
      }
      expect(positions).toEqual(new Set([1, 2, 4]));
      expect(selected.has(course === "初級" ? "クジラ" : "潜水")).toBe(true);
      expect(selected.has(course === "初級" ? "潜水" : "クジラ")).toBe(false);
      if (course !== "上級") expect([...selected].some(name => name.includes("十二泳法"))).toBe(false);
      for (const focus of focusOptions[course]) {
        const result = buildPlan({ ...auto, focus }, manual);
        expect(result.rounds.every(row => row.find(item => item.focus)?.focusLabel === focus)).toBe(true);
      }
    }
    for (let variant = 0; variant < 12; variant++) {
      const result = buildPlan({ ...settings, course: "上級", focus: "十二泳法", count: 1 }, manual, undefined, undefined, variant);
      combinations.add(result.rounds[0].find(item => item.focus)!.name);
    }
    const expected = ["バタフライ", "背泳ぎ", "平泳ぎ", "クロール"].flatMap(hand =>
      (hand === "背泳ぎ" ? ["背面キック", "仰向けで平泳ぎのキック", "仰向けでドルフィンキック"]
        : ["バタ足", "平泳ぎのキック", "ドルフィンキック"]).map(foot =>
        `十二泳法（手は${hand}、足は${foot}）`));
    expect(combinations).toEqual(new Set(expected));
  });

  it("初期索引でも専用種目を照合し、休館を挟んでも重点の練習方法を変える", () => {
    const index = manualIndex(snapshot);
    for (const course of courses) {
      for (const focus of focusOptions[course]) {
        for (const date of ["2026-09-02", "2026-03-24"]) {
          const input = { ...settings, course, focus, date, month: date.slice(0, 7) };
          const result = validPlan(buildPlan(input, index));
          expect(result).toEqual(buildPlan(input, snapshot));
          const methods = result.rounds.map(row => {
            const item = row.find(item => item.focus)!;
            expect(item.focusLabel).toBe(focus);
            if (focus === "潜水") expect(item.practice).toMatch(/短く潜り|短く潜って/);
            expect(row.some(item => item.name === "自由泳ぎ")).toBe(true);
            return item.name + item.practice;
          });
          expect(methods[0]).not.toEqual(methods[1]);
          expect(methods[2]).not.toEqual(methods[3]);
          const alternate = buildPlan(input, index, undefined, undefined, 1);
          expect(alternate.rounds[0].find(item => item.focus)).not.toEqual(result.rounds[0].find(item => item.focus));
        }
      }
    }
  });

  it("実際に選ばれる方法を記事ごとに数え、コースをまたぐ共通練習は一度だけ数える", () => {
    const all = new Set<string>();
    const expected = {
      初級: { 顔つけ: 4, バタ足: 5, ラッコ: 3, "ボビング（水中ジャンプ）": 3, クジラ: 3 },
      中級: { バタ足: 5, 背面キック: 4, クロール: 4, 潜水: 3, "中級｜息継ぎのリズムを保つ15m": 3, "30mクロール｜帰りも息継ぎを続ける": 3 },
      上級: { クロール: 4, 潜水: 3, バタフライ: 3, 背泳ぎ: 3, 平泳ぎ: 3, ターン: 3 },
    };
    for (const course of courses) {
      const methods = new Map<string, Set<string>>();
      for (let variant = 0; variant < 30; variant++) {
        const input = { ...settings, course, focus: "", date: "2026-09-02", count: 1 };
        const row = buildPlan(input, snapshot, undefined, undefined, variant).rounds[0];
        for (const item of row.slice(1, 5)) {
          expect(item.review).toBeUndefined();
          if (item.name === "自由泳ぎ" || item.name.startsWith("十二泳法")) continue;
          expect(item.href).toBe("/manual/" + encodeURIComponent(item.name));
          expect(item.practice).toBeTruthy();
          const choices = methods.get(item.name) ?? new Set<string>();
          choices.add(item.practice!);
          methods.set(item.name, choices);
          all.add(item.practice!);
        }
      }
      expect(Object.fromEntries([...methods].map(([name, list]) => [name, list.size]))).toEqual(expected[course]);
    }
    expect(all.size).toBe(47);
    expect([...all].join(" ")).toMatch(/おもちゃまで板キック/);
    expect([...all].join(" ")).toMatch(/かかとジャンプ/);
    expect([...all].join(" ")).toMatch(/ジャンプバタフライ/);
  });

  it("重点の復習と発展を2・4回目の時間内に収め、休館を挟んでも前回の動きを引き継ぐ", () => {
    for (const course of courses) {
      for (const focus of ["", ...focusOptions[course]]) {
        for (const minutes of [10, 50, 180]) {
          for (const date of ["2026-03-24", "2026-12-22", "2026-09-02"]) {
            const input = { ...settings, course, focus, minutes, date, month: date.slice(0, 7) };
            for (let variant = 0; variant < 6; variant++) {
              const result = validPlan(buildPlan(input, snapshot, undefined, undefined, variant));
              const core = result.rounds.map(row => row.find(item => item.focus)!);
              for (const i of [0, 2]) {
                const [first, next] = [core[i], core[i + 1]];
                expect(first.review).toBeUndefined();
                expect(next.focusLabel).toBe(first.focusLabel);
                expect(next.href).toBe(first.href);
                expect(next.review).toBeTruthy();
                expect(next.practice).toBeTruthy();
                expect(next.practice).not.toEqual(first.practice);
                const review = reviewMinutes(next.minutes);
                expect(review).toBe(minutes === 10 ? 1 : 2);
                expect(next.minutes - review).toBeGreaterThan(0);
                if (minutes === 50) expect(next.minutes - review).toBe(10);
                if (practiceSafety(next.name)) expect(next.review).toContain("プールサイドで");
                if (focus === "十二泳法") expect(next.review).toBe(first.name);
              }
              if (focus) {
                const methods = core.map(item => item.practice ?? item.name);
                expect(methods[1]).not.toEqual(methods[2]);
                expect(methods.slice(0, 2)).not.toEqual(methods.slice(2));
              }
              expect(result.rounds.flat().filter(item => item.review)).toHaveLength(2);
              expect(validPlan(JSON.parse(JSON.stringify(result)))).toEqual(result);
            }
          }
        }
      }
    }
  });

  it("3候補の種目も別案で発展の内容が変わる", () => {
    for (const [course, focus] of [["初級", "クジラ"], ["中級", "潜水"], ["上級", "平泳ぎ"]] as const) {
      const methods = new Set<string>();
      for (let variant = 0; variant < 3; variant++) {
        const result = buildPlan({ ...settings, course, focus }, snapshot, undefined, undefined, variant);
        methods.add(result.rounds[1].find(item => item.focus)!.practice!);
      }
      expect(methods.size).toBe(2);
    }
  });

  it("板キックの次は合図で強弱を変え、対応する動きだけを短く復習する", () => {
    const input = { ...settings, course: "初級" as const, focus: "バタ足", date: "2026-03-24", month: "2026-03" };
    const result = [0, 1, 2].map(variant => buildPlan(input, snapshot, undefined, undefined, variant))
      .find(plan => plan.rounds[1].some(item => item.review === "板キック"))!;
    const first = result.rounds[0].find(item => item.focus)!;
    const next = result.rounds[1].find(item => item.focus)!;
    expect(first.practice).toContain("板を持ち");
    expect(next.practice).toContain("合図でキックを強くしたり弱くしたり");
    expect(first.alternative).toContain("腰かけ");
    expect(next.alternative).toBeUndefined();
  });

  it("練習が2記事だけなら、同じ記事を繰り返さず不足を伝える", () => {
    const pages = snapshot.pages.filter(item => item.parentId !== "初級" || ["バタ足", "顔つけ"].includes(item.title));
    expect(() => buildPlan({ ...settings, course: "初級", focus: "" }, { ...snapshot, pages })).toThrow("練習例が不足");
  });

  it("旧6行・空欄の評価とメモを読み取り、新規7行と混在させられる", () => {
    const old = { ...plan, minutes: 40, rounds: plan.rounds.map(row => row.filter(item => item.name !== "自由泳ぎ").map((item, i) => ({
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
    const selected = buildPlan(options, { ...snapshot, pages }).rounds[0].find(item => item.focus)!;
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
    const support = plan.rounds[0].findIndex(item => item.href && !item.focus && item.name !== "自由泳ぎ");
    await expect(replaceExercise(plan, 1, support, "別の練習", snapshot, [], generate)).rejects.toThrow(Unavailable);
    expect(JSON.stringify(generate.mock.calls)).not.toMatch(/潜水|クジラ|ヘルパー無し/);
  });

  it("時間・用具・重点・カテゴリを検証して一つだけ変える", async () => {
    const row = plan.rounds[0];
    const support = row.findIndex(item => !item.focus && item.name !== "自由泳ぎ" && item.href);
    const focus = row.findIndex(item => item.focus);
    const swap = (minutes: number, note: string) => replaceExercise(plan, 1, support, "用具なし", snapshot, [],
      async () => ({ index: 0, minutes, note }));
    const adjusted = await swap(8, "短い距離で繰り返す");
    expect(adjusted.rounds[0][support]).not.toEqual(row[support]);
    expect(adjusted.rounds[0].filter((_, i) => i !== support)).toEqual(row.filter((_, i) => i !== support));
    expect(adjusted.rounds.slice(1)).toEqual(plan.rounds.slice(1));
    expect(adjusted.focus).toEqual(plan.focus);
    await expect(swap(9, "短い距離で繰り返す")).rejects.toThrow(Unavailable);
    await expect(swap(8, "板を使う")).rejects.toThrow(Unavailable);
    await expect(replaceExercise(plan, 1, support, "簡単に", snapshot, [], async () => { throw new Error(); })).rejects.toThrow();
    const alternative = { ...snapshot, pages: [...snapshot.pages, page("息継ぎの練習", "中級")] };
    const different = await replaceExercise(plan, 1, focus, "別の練習", alternative, [], async () => ({
      index: 0, minutes: 12, note: "クロールで息継ぎのリズムを保ちます。",
    }));
    expect(different.rounds[0][focus].name).toMatch(/クロール|息継ぎ/);
    expect(different.focus).toBe(plan.focus);
    expect(different.rounds[0][focus].href).not.toBe(row[focus].href);
    const following = different.rounds[1].find(item => item.focus)!;
    expect(following.review).toBe(different.rounds[0][focus].name);
    expect(JSON.stringify(different.rounds.slice(1))).not.toContain(different.rounds[0][focus].note);
    const crawl = buildPlan({ ...settings, focus: "クロール" }, snapshot);
    const generate = vi.fn(async () => ({ index: 0, minutes: 8, note: "短く区切る" }));
    const crawlSupport = crawl.rounds[0].findIndex(item => !item.focus && item.name !== "自由泳ぎ" && item.href);
    const next = await replaceExercise(crawl, 1, crawlSupport, "別の練習", snapshot, [], generate);
    expect(new Set(next.rounds[0].slice(1, 5).map(item => item.href)).size).toBe(4);
    expect(JSON.stringify(generate.mock.calls)).not.toContain(crawl.rounds[0].find((item, i) =>
      i !== crawlSupport && item.href && item.name !== "自由泳ぎ" && !item.focus)!.name);
  });
});
