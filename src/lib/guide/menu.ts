import type { ManualBlock, ManualPage, ManualSnapshot } from "@/src/types/manual";
import { coachingCourses } from "@/src/lib/manuals/field-navigation";
import { BadInput, cleanText, Unavailable, undoWindow, validMonth, type Entry, type Post } from "./records";
import { emergencySearch, emergencyWords, restrictedPractice, safePassage, safeText, searchTerms } from "./search";
import type { Ask } from "./ai";
import { dateLabel, schedule, todayJst, validDate } from "./dates";

export const courses = ["初級", "中級", "上級"] as const;
export type Course = typeof courses[number];
export const focusOptions = {
  初級: ["顔つけ", "バタ足", "ラッコ", "クジラ"],
  中級: ["クロールの息継ぎ", "クロール", "背面キック", "潜水"],
  上級: ["平泳ぎ", "背泳ぎ", "バタフライ", "クロール", "ターン", "十二泳法", "潜水"],
};
export const situationOptions = {
  初級: ["顔を水につけるのが怖い", "仰向けが怖い"],
  中級: ["息継ぎで前の手が沈む"],
  上級: [],
};
export const choices = ["簡単に", "難しく", "別の練習", "遊びを加える", "用具なし"] as const;
export const levels = ["簡単", "ちょうどよい", "難しい"] as const;
export const results = ["実施", "一部実施", "未実施"] as const;
export type Settings = { course: Course; group: string; month: string; date?: string; minutes: number; count: number; people: number; focus: string };
type Guidance = { label: string; text: string };
export type Exercise = {
  name: string; category: string; href: string; minutes: number;
  note?: string; focus?: boolean; idea?: string; guidance?: Guidance[];
  practice?: string;
  focusLabel?: string;
};
export type Plan = Settings & { rounds: Exercise[][]; dates?: string[]; reason?: string };
type ReflectionFields = { status?: string; level: string; notes: string[] };
export type Feedback = ReflectionFields & { round: number; scores: string[]; date?: string };
export const reflectionCourses = [...courses, "チャレンジ"] as const;
export type DirectFeedback = ReflectionFields & {
  format: "direct-v1";
  course: typeof reflectionCourses[number];
  group: string;
  date: string;
};
export const noteNames = ["気づいたこと", "うまくいった工夫", "次の担当者へのメモ"];
export type SavedPlan = { id: string; plan: Plan; feedback: Feedback[] };
export type Proposal = { reason: string; change: string };
export const distance = { 初級: 90, 中級: 150, 上級: 300 };

export function defaults(course: Course) {
  return { people: course === "上級" ? 12 : 8, minutes: 50, count: 4 };
}

function integer(value: unknown, min: number, max: number) {
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) throw new BadInput();
  return value;
}

export function roundDate(plan: Plan, index: number) {
  return plan.dates?.[index] ?? (plan.count === 1 ? plan.date : undefined);
}

export function planLabel(plan: Settings) {
  const [year, month] = plan.month.split("-");
  const period = plan.date ? (plan.count === 4 ? "初回 " : "") + dateLabel(plan.date) : year + "年" + Number(month) + "月";
  return [period, plan.count + "回分", plan.course, plan.group].filter(Boolean).join(" ・ ");
}

export function settings(input: Record<string, unknown>): Settings {
  if (!courses.includes(input.course as Course) || !validMonth(input.month)) throw new BadInput();
  const course = input.course as Course;
  const date = input.date;
  if (date !== undefined && (!validDate(date) || date.slice(0, 7) !== input.month
    || (input.count !== 1 && input.count !== 4))) throw new BadInput();
  return {
    ...(date ? { date } : {}),
    course, month: input.month, group: cleanText(input.group ?? "", 40, true),
    people: integer(input.people, 1, 100), minutes: integer(input.minutes, 10, 180),
    count: integer(input.count, 1, 12), focus: cleanText(input.focus ?? "", 80, true),
  };
}

export function previous(month: string) {
  const date = new Date(month + "-01T00:00:00Z");
  date.setUTCMonth(date.getUTCMonth() - 1);
  return date.toISOString().slice(0, 7);
}

function category(name: string) {
  if (/バタ足|キック|足の動き/.test(name)) return "キック";
  if (/息継ぎ|呼吸|ブレス|顔つけ/.test(name)) return "呼吸";
  if (/浮き|ラッコ|けのび|け伸び/.test(name)) return "姿勢";
  if (/ターン/.test(name)) return "ターン";
  if (/ボビング/.test(name)) return "水慣れ";
  if (/クロール|背泳ぎ|平泳ぎ|バタフライ|泳法/.test(name)) return "泳法";
  return name;
}

function guidanceFor(page: ManualPage, focus: string): Guidance[] {
  const sections = new Map<string, ManualBlock[]>();
  let section = "";
  for (const block of page.blocks) {
    if (block.type === "heading_1" || block.type === "heading_2") {
      section = block.richText.map(part => part.text).join("").trim();
      sections.set(section, [...block.children]);
    } else sections.get(section)?.push(block);
  }
  const textOf = (block: ManualBlock) => "richText" in block ? block.richText.map(part => part.text).join("").trim() : "";
  const points = sections.get("指導のポイント") ?? [];
  const observation = points.find(block => block.type === "callout" && block.icon === "👀");
  const warning = points.find(block => block.type === "callout" && block.icon?.startsWith("⚠"));
  const cases = [...sections].find(([heading]) => heading.startsWith("こんなときは"))?.[1] ?? [];
  const terms = searchTerms(focus).filter(term => term.length > 1);
  const symptomWords = focus.split(/[がをでにのは]/).filter(word => word.length >= 2);
  terms.push(...symptomWords);
  const symptoms = cases.filter(block => block.type === "toggle" || (block.type === "heading_3" && block.isToggleable));
  const situation = symptoms.find(block => terms.some(term => textOf(block).includes(term))) ?? symptoms[0];
  const lines = situation?.children.flatMap(block => textOf(block).split("\n")) ?? [];
  const variation = (sections.get("練習のバリエーション") ?? []).flatMap(block => textOf(block).split("\n"));
  const safety = (sections.get("安全上の注意") ?? []).map(textOf).find(Boolean);
  const hints = [
    ["観察", observation && textOf(observation).split("\n").at(-1)],
    ["声かけ", lines.find(line => /声かけ|声掛け|「/.test(line))],
    ["難しいときは", variation.find(line => /難しいときは/.test(line))
      ?? lines.find(line => !/声かけ|声掛け|「|次に見る/.test(line))],
    ["発展", variation.find(line => /発展|できるようになったら|できたら|慣れたら|次は/.test(line))],
    ["安全", warning ? textOf(warning) : safety],
  ];
  return hints.flatMap(([label, text]) => {
    if (!text || !label || text.length > 180 || restrictedPractice.test(text)) return [];
    const excerpt = text.replace(/^(?:声かけ|声掛け|発展|難しいときは|できるようになったら|観察点)[：:、\s]*/, "");
    return excerpt ? [{ label, text: excerpt }] : [];
  });
}

const strokes = ["バタフライ", "背泳ぎ", "平泳ぎ", "クロール"];
const kicks = ["バタ足", "平泳ぎのキック", "ドルフィンキック"];
const backKicks = ["背面キック", "仰向けで平泳ぎのキック", "仰向けでドルフィンキック"];

export function combination(hand: string, index: number) {
  const feet = hand === "背泳ぎ" ? backKicks : kicks;
  return `十二泳法（手は${hand}、足は${feet[index % feet.length]}）`;
}

export function practiceSafety(name: string) {
  if (name !== "クジラ" && name !== "潜水") return;
  return {
    check: "本人の希望、担当者の実演、合図、待つ子を含む全員の監視体制を確認。" +
      (name === "クジラ" ? "両腕のヘルパーを確認。" : "") +
      "一人ずつ行い、浮上後の呼吸と表情まで見守ります。過換気、長い息止め、時間や距離の競争は禁止です。",
    alternative: name === "クジラ" ? "水に触れる遊び" : "水面で浮く練習",
  };
}

function linkedExercise(page: ManualPage) {
  return { name: page.title, category: category(page.title), href: "/manual/" + encodeURIComponent(page.slug) };
}

export function catalog(snapshot: ManualSnapshot, input: Settings) {
  const { courses } = coachingCourses(snapshot);
  const course = courses.find(item => item.title === input.course);
  const beginner = courses.find(item => item.title === "初級");
  const middle = courses.find(item => item.title === "中級");
  const pages = [...(course?.pages ?? [])];
  if (input.course === "中級") pages.push(...(beginner?.pages ?? []).filter(page => page.title === "バタ足"));
  if (input.course === "上級") pages.push(...(middle?.pages ?? []).filter(page => page.title === "クロール"));
  const choices = pages.filter(page => !restrictedPractice.test(page.title)
    && /バタ足|キック|顔つけ|呼吸|息継ぎ|ブレス|背浮き|ラッコ|けのび|け伸び|クロール|背泳ぎ|平泳ぎ|バタフライ|泳法|水慣れ|浮く|ボビング|姿勢|プル|スカーリング|ストローク|ターン/.test(page.title)
    && !/緊急|事故|安全|禁止|危険|注意点|進級|昇級|記録会|準備|十二泳法/.test(page.title))
    .map(page => {
      const guidance = guidanceFor(page, input.focus);
      return { ...linkedExercise(page), ...(guidance.length ? { guidance } : {}) };
    });
  return [...new Map(choices.map(item => [item.name, item])).values()];
}

export function eligibleIdeas(posts: Post[], now: number) {
  return posts.filter(row => row.kind === "投稿" && row.target === "ideas" &&
    now - Date.parse(row.created) >= undoWindow && !emergencyWords.test(row.body) && !restrictedPractice.test(row.body) && safePassage(row.body));
}

type Practice = Omit<Exercise, "minutes">;

function practicePool(snapshot: ManualSnapshot, input: Settings) {
  const { courses } = coachingCourses(snapshot);
  const course = courses.find(item => item.title === input.course);
  const beginner = courses.find(item => item.title === "初級");
  const middle = courses.find(item => item.title === "中級");
  const free = [...(course?.pages ?? []), ...(beginner?.pages ?? []), ...snapshot.pages].find(page => page.title === "自由泳ぎ");
  const twelve = input.course === "上級" ? course?.pages.find(page => page.title === "十二泳法") : undefined;
  const specialty = input.course === "初級"
    ? beginner?.pages.find(page => page.title === "クジラ")
    : middle?.pages.find(page => page.title === "潜水");
  const items: Practice[] = catalog(snapshot, input);
  if (twelve) items.push(linkedExercise(twelve));
  // The signed index preserves headings, and the API verifies every selected article.
  if (specialty?.headings.some(heading => heading.text === "安全上の注意")) {
    items.push(linkedExercise(specialty));
  }
  if (!free || items.length < 3 || new Set(items.map(item => item.category)).size < 2) {
    throw new Unavailable("このコースの練習例が不足しています。公式マニュアルを確認してください。");
  }
  return { items, free: linkedExercise(free), twelve };
}

function focusFor(input: Settings, items: Practice[]) {
  const terms = searchTerms(input.focus === "クロールの息継ぎ" ? "息継ぎ" : input.focus);
  const selected = items.find(item => item.name === input.focus) ?? items.find(item => item.name.includes(input.focus))
    ?? terms.flatMap(term => items.filter(item => term && item.name.includes(term)))[0];
  if (!selected) throw new Unavailable("重点に合う公式の練習例がありません。別の重点を選んでください。");
  return selected;
}

// Short practice prompts keyed to the official exercise. The article supplies
// the detailed instructions and safety notes, including during a cold start.
const practiceMethods: [RegExp, string[]][] = [
  [/ラッコ|背浮き/, ["体を支えながら、仰向けで天井を見ます。", "体を支え、お山座りの姿勢を試します。"]],
  [/顔つけ/, ["自分で手に水をすくい、頬を濡らします。", "口を水につけて泡を出します。"]],
  [/ボビング/, ["足が着く水深で、膝を曲げてみます。", "顔を出したら一度立ち、呼吸を整えます。"]],
  [/背面キック/, ["板をお腹に置いたときと頭側に持ったときの姿勢を比べます。", "膝の裏をゆるめて、小さな波を作ります。"]],
  [/バタ足|キック/, ["板を使い、水面近くをけります。", "キックの音を聞き、けり方を変えて比べます。"]],
  [/ターン/, ["壁にタッチして向きを変える動きを試します。", "回った後に見る目印を決めて、向きを確かめます。"]],
  [/平泳ぎ/, ["足裏で水を押す動きをゆっくり試します。", "胸の前で手を返す動きを試します。", "かいて、けって、伸びる順番を確かめます。"]],
  [/背泳ぎ/, ["天井の線を目印にして、進む方向を確かめます。", "目の上を通ってバンザイするように腕を回します。"]],
  [/バタフライ/, ["水面で気をつけの姿勢を取り、キックを試します。", "手の入水で弱く、水を押すときに強くキックします。"]],
  [/息継ぎ|呼吸|ブレス|クロール/, ["ゆっくり腕を回し、息継ぎの動きを確かめます。", "足は速く、手はゆっくり動かします。", "いつもの泳ぎで前の手が沈む瞬間を見ます。"]],
  [/けのび|け伸び/, ["壁をけった直後の姿勢を見ます。", "伸びた姿勢で腕が開くタイミングを確かめます。"]],
];

function practiceFor(item: Practice, turn: number, twelve?: ManualPage) {
  if (item.name === "十二泳法") {
    return { ...item, name: combination(strokes[Math.floor(turn / 3) % strokes.length], turn) };
  }
  if (twelve && strokes.includes(item.name) && turn % 2 === 1) {
    return { ...linkedExercise(twelve), name: combination(item.name, Math.floor(turn / 2)) };
  }
  if (practiceSafety(item.name)) {
    const methods = item.name === "クジラ"
      ? ["手の動きに注目し、本人が動かしやすい向きを確かめます。", "足の動きと体の向きを見て、浮上後に本人と振り返ります。"]
      : ["本人のタイミングで短く潜り、余裕のあるうちに浮上。浮き方の違いを聞きます。", "短く潜って体の向きを変え、すぐ浮上。呼吸が整ってから動きの違いを聞きます。"];
    return { ...item, practice: methods[turn % methods.length] };
  }
  const methods = practiceMethods.find(([pattern]) => pattern.test(item.name))?.[1];
  const method = methods ? methods[turn % methods.length] : turn % 2 === 0
    ? "見本から一つ動きを選び、試してみます。"
    : "本人が変えたいところを選び、いつもの泳ぎと比べます。";
  return { ...item, practice: method };
}

export function buildPlan(input: Settings, snapshot: ManualSnapshot, proposal?: Proposal, idea?: Post,
  variant = 0): Plan {
  const allowedPractice = practiceSafety(input.focus) && focusOptions[input.course].includes(input.focus);
  if (!allowedPractice && emergencySearch(input.focus, snapshot)) throw new Unavailable("公式マニュアルで安全上の注意と対応を確認してください。");
  const { items, free, twelve } = practicePool(snapshot, input);
  const fixed = input.focus ? focusFor(input, items) : undefined;
  const dates = input.date ? schedule(input.date, input.count, input.group).dates : undefined;
  if (dates && dates.length !== input.count) throw new BadInput();
  const dayFor = (index: number) => Math.floor(Date.parse(dates?.[index] ?? input.month + "-01") / 86400000)
    + (dates ? 0 : index * 7);
  const preparation = Math.min(5, Math.floor(input.minutes / 10));
  const play = Math.min(8, Math.floor(input.minutes * 0.16));
  const closing = Math.min(2, Math.max(1, Math.floor(input.minutes / 25)));
  const lesson = input.minutes - preparation - play - closing;
  const work = Math.max(1, Math.round(lesson * 8 / 35));
  const core = Math.max(1, Math.round(lesson * 12 / 35));
  const rounds: Exercise[][] = Array.from({ length: input.count }, (_, index) => {
    const day = dayFor(index);
    const pair = Math.floor(index / 2);
    const firstDay = dayFor(pair * 2);
    // Every weekly class advances by one place, even if the pool size is a multiple of seven.
    const slot = Math.floor(firstDay / 7) + firstDay % 7 + variant;
    const startDay = dayFor(0);
    const firstSlot = Math.floor(startDay / 7) + startDay % 7 + variant;
    const selected = slot % items.length;
    const focus = fixed ?? items[pair > 0 && selected === firstSlot % items.length ? (selected + 1) % items.length : selected];
    // A closure can skip a week. Advance by one in the two- and three-method
    // cycles even then, while keeping the actual date for the other choices.
    const elapsed = day - firstDay;
    const turn = day + variant + (index % 2 ? 1 - elapsed % 6 : 0);
    const practice = practiceFor(focus, turn, items.length >= 4 ? twelve : undefined);
    const others = items.filter(item => item !== focus && item.href !== practice.href);
    const supports = others.filter(item => item.category !== focus.category);
    const first = supports[(day + variant) % supports.length];
    const remaining = others.filter(item => item.href !== first.href);
    const second = remaining[(Math.floor(day / 7) + Math.floor(variant / supports.length)) % remaining.length];
    const firstPractice = practiceFor(first, turn + 1);
    const secondPractice = practiceFor(second, turn + 2);
    const training: Exercise[] = [
      { ...firstPractice, minutes: work, ...(proposal && !practiceSafety(first.name) ? { note: proposal.change } : {}) },
      { ...secondPractice, minutes: work },
      { ...practice, minutes: core, focus: true, focusLabel: input.focus || focus.name },
    ];
    const position = (day + variant) % 3;
    const purpose = ["泳ぎを見て次の練習を調整", "気分を切り替える", "習った動きを自分で試す"][position];
    training.splice([0, 1, 3][position], 0, {
      ...free, minutes: lesson - work * 2 - core,
      practice: purpose + "。子どもが泳ぎ方を選び、コーチは呼吸と工夫を見ます。",
    });
    return [
      { name: "全体挨拶・シャワー・準備", category: "準備", href: "", minutes: preparation },
      ...training,
      { name: "遊び・片付け", category: "片付け", href: "", minutes: play },
      { name: "挨拶", category: "終了", href: "", minutes: closing },
    ];
  });
  if (idea) {
    const exercise = rounds[0].slice(1, 5).find(item => item.name !== "自由泳ぎ" && searchTerms(item.name).some(term => idea.body.includes(term)));
    if (!exercise) throw new Unavailable("このアイデアに合う練習が見つかりません。重点を変更してください。");
    exercise.idea = idea.id;
  }
  return { ...input, ...(dates ? { dates } : {}), rounds, ...(proposal ? { reason: proposal.reason } : {}) };
}

export function validPlan(plan: Plan) {
  const input = settings(plan);
  if (plan.dates !== undefined) {
    if (!input.date || !Array.isArray(plan.dates)) throw new BadInput();
    const expected = schedule(input.date, input.count, input.group);
    if (expected.error || plan.dates.length !== input.count || expected.dates.some((date, i) => date !== plan.dates?.[i])) throw new BadInput();
  } else if (input.date && input.count !== 1) throw new BadInput();
  if (!Array.isArray(plan.rounds) || plan.rounds.length !== input.count) throw new BadInput();
  for (const row of plan.rounds) {
    if (!Array.isArray(row) || ![6, 7].includes(row.length) || row.reduce((sum, item) => sum + integer(item.minutes, 1, 180), 0) !== input.minutes
      || row.filter(item => item.focus).length !== 1) throw new BadInput();
    const hasFree = row.some(item => item.name === "自由泳ぎ");
    const practice = row.slice(1, hasFree ? 5 : 4).filter(item => item.name !== "自由泳ぎ");
    if (new Set(practice.map(item => item.category)).size < 2) throw new BadInput();
    if (hasFree && (row.length !== 7 || practice.length !== 3 || !practice.some(item => item.focus))) throw new BadInput();
    for (const exercise of row) {
      cleanText(exercise.name, 250);
      cleanText(exercise.category, 250);
      if (exercise.name.startsWith("十二泳法") && (input.course !== "上級" ||
        !strokes.some(hand => kicks.some((_, index) => combination(hand, index) === exercise.name)))) throw new BadInput();
      if (exercise.focusLabel !== undefined) cleanText(exercise.focusLabel, 250);
      if (exercise.practice !== undefined) cleanText(exercise.practice, 200);
      if (exercise.note !== undefined) cleanText(exercise.note, 350);
      if (exercise.guidance !== undefined) {
        if (!Array.isArray(exercise.guidance) || exercise.guidance.length > 5) throw new BadInput();
        for (const hint of exercise.guidance) {
          cleanText(hint.label, 20);
          cleanText(hint.text, 180);
        }
      }
      if (exercise.idea && !/^[a-f0-9]{32,64}$/.test(exercise.idea)) throw new BadInput();
      if (exercise.href && !/^\/(?:manual\/[^/?#]+|ideas\?topic=[a-f0-9]{64})$/.test(exercise.href)) throw new BadInput();
    }
  }
  return plan;
}

function reflectionFields(input: Record<string, unknown>): ReflectionFields {
  if ((input.status !== undefined && !results.includes(input.status as typeof results[number])) || !levels.includes(input.level as typeof levels[number])
    || !Array.isArray(input.notes) || ![2, noteNames.length].includes(input.notes.length)) throw new BadInput();
  return {
    ...(input.status !== undefined ? { status: input.status as string } : {}), level: input.level as string,
    notes: input.notes.map(note => cleanText(note, 600, true)),
  };
}

export function directFeedback(input: Record<string, unknown>): DirectFeedback {
  const date = input.date;
  if (!validDate(date) || !reflectionCourses.includes(input.course as DirectFeedback["course"]) || date > todayJst() ||
    input.id !== undefined || input.round !== undefined || input.scores !== undefined) throw new BadInput();
  return {
    format: "direct-v1", course: input.course as DirectFeedback["course"], date,
    group: cleanText(input.group ?? "", 40, true), ...reflectionFields(input),
  };
}

export function directTarget(value: DirectFeedback) {
  return value.course + "/" + value.group + "/" + value.date.slice(0, 7);
}

export function directRecords(rows: Entry[]) {
  return rows.filter(row => row.kind === "振り返り" && !row.parent && row.state === "保存").flatMap(row => {
    try {
      const raw = JSON.parse(row.body);
      if (raw?.format !== "direct-v1") return [];
      const value = directFeedback(raw);
      return directTarget(value) === row.target ? [value] : [];
    } catch (error) {
      if (error instanceof BadInput || error instanceof SyntaxError) return [];
      throw error;
    }
  }).sort((a, b) => b.date.localeCompare(a.date));
}

export function feedback(input: Record<string, unknown>, plan: Plan): Feedback {
  const round = integer(input.round, 1, plan.count);
  if (!Array.isArray(input.scores) || input.scores.length !== plan.rounds[round - 1].length
    || input.scores.some(score => score !== "" && !levels.includes(score))) throw new BadInput();
  const fields = reflectionFields(input);
  const date = input.date;
  if (date !== undefined && (!validDate(date) || date > todayJst())) throw new BadInput();
  return { round, ...(date ? { date } : {}), ...(fields.status ? { status: fields.status } : {}), level: fields.level, scores: input.scores, notes: fields.notes };
}

export function reflectionText(value: Feedback | DirectFeedback, plan?: Plan) {
  if ("round" in value && !plan) throw new BadInput();
  const heading = "course" in value ? value.course : plan!.course + (plan!.count === 1 ? "" : " ・ 第" + value.round + "回");
  const scores = "scores" in value ? value.scores.flatMap((score, index) =>
    score ? [plan!.rounds[value.round - 1][index].name + " " + score] : []) : [];
  const notes = value.notes.flatMap((note, index) => note ? ["\n【" + noteNames[index] + "】\n" + note] : []);
  return [heading, (value.status ? value.status + " ・ " : "") + "全体の難易度 " + value.level, ...scores, ...notes].join("\n");
}

export function savedPlans(rows: Entry[]): SavedPlan[] {
  const active = rows.filter(row => row.state === "保存");
  return active.filter(row => row.kind === "案" && !row.parent).sort((a, b) => Date.parse(b.created) - Date.parse(a.created)).map(row => {
    const plan = validPlan(JSON.parse(row.body));
    const notes = active.filter(item => item.kind === "振り返り" && item.parent === row.id && item.target === row.target)
      .map(item => feedback(JSON.parse(item.body), plan));
    return { id: row.id, plan, feedback: notes };
  });
}

function themes(notes: string[]) {
  const patterns: [RegExp, string][] = [
    [/短く|短い|区切|小分け|細かく/, "短い区間に分ける"],
    [/板|用具|道具|ビート板|配布|受け渡し/, "用具の準備や配布"],
    [/時間がかか|待ち時間|待機|待つ/, "待ち時間が長い"],
    [/できた|続けられ|うまくい|効果|好評/, "工夫が有効"],
    [/難し|苦手|できな|続かな|失敗/, "難度の調整が必要"],
    [/休憩|疲れ|休む/, "休憩の確保"],
    [/声かけ|声掛け|声をかけ/, "声かけの工夫"],
    [/実演|見本|手本/, "見本の提示"],
    [/楽し|遊び|ゲーム/, "遊びを取り入れる"],
    [/反復|繰り返|復習/, "反復練習"],
    [/息継ぎ|呼吸|ブレス/, "呼吸練習"],
    [/キック|バタ足/, "キック練習"],
    [/姿勢|浮き|ラッコ/, "姿勢や浮き方"],
  ];
  return notes.map(note => patterns.filter(([pattern]) => pattern.test(note)).map(([, theme]) => theme));
}

export async function propose(input: Settings, saved: SavedPlan[], generate: Ask, direct: DirectFeedback[] = []): Promise<Proposal | null> {
  if (!input.group) return null;
  const month = previous(input.month);
  const records = saved.filter(({ plan }) => plan.course === input.course && plan.group === input.group)
    .flatMap(({ plan, feedback }) => feedback
      .filter(item => (item.date?.slice(0, 7) ?? plan.month) === month)
      .map(({ level, status, scores, notes }) => ({ level, status, scores, themes: themes(notes) })));
  for (const item of direct) {
    if (item.course === input.course && item.group === input.group && item.date.slice(0, 7) === month) {
      records.push({ level: item.level, status: item.status, scores: [], themes: themes(item.notes) });
    }
  }
  if (!records.length) return null;
  const result = await generate("前月の傾向を集約し、変更点と理由だけを提案する。原文や個人情報は引用しない。形式は {change:'変更点',reason:'理由'}。", { course: input.course, records });
  const change = cleanText(result.change, 200);
  const reason = cleanText(result.reason, 200);
  if (!safeText(change) || !safeText(reason) || emergencyWords.test(change + reason) || restrictedPractice.test(change + reason) || [change, reason].some(text => text.includes(input.group))) throw new Unavailable();
  return { change, reason };
}

export async function replaceExercise(
  plan: Plan, round: number, index: number, condition: string, snapshot: ManualSnapshot, posts: Post[], generate: Ask,
) {
  const exercises = plan.rounds[integer(round, 1, plan.count) - 1];
  const original = exercises[integer(index, 1, exercises.some(item => item.name === "自由泳ぎ") ? 4 : 3)];
  if (original.name === "自由泳ぎ" || original.name.startsWith("十二泳法")) throw new BadInput();
  const swimmingName = (name: string) => name.replace(/\d+m/g, "");
  if (emergencySearch(plan.focus, snapshot) || emergencySearch(original.name, snapshot)) throw new BadInput();
  if (!choices.includes(condition as typeof choices[number]) || !safePassage(plan.focus) || !safePassage(swimmingName(original.name))) throw new BadInput();
  const sameFocus = (name: string) => name === original.name ||
    (/(息継ぎ|呼吸|ブレス)/.test(original.name) && /(息継ぎ|呼吸|ブレス)/.test(name));
  const used = new Set(exercises.slice(1, 5).filter(item => item !== original).map(item => item.href));
  const alternatives = catalog(snapshot, plan).filter(item => !used.has(item.href) && safePassage(swimmingName(item.name)) && (!original.focus || sameFocus(item.name))
    && (condition !== "別の練習" || item.name !== original.name));
  const examples = eligibleIdeas(posts, Date.now()).filter(item => searchTerms(original.name).some(term => item.body.includes(term)));
  if (!alternatives.length) throw new Unavailable("条件に合う練習例がありません。");
  const answer = await generate(
    "指定条件に合う候補を一つ選び、元の時間枠と重点を維持する。条件に合わない場合は空のJSONを返す。用具なしは用具の使用を含めない。形式は {index:0,minutes:8,note:'練習方法',exampleIndex:0}。exampleIndexは使用した場合だけ付与。",
    { course: plan.course, focus: plan.focus, condition, name: original.name, minutes: original.minutes,
      options: alternatives.map(item => item.name), examples: examples.map(item => item.body.slice(0, 180)) },
  );
  const next = alternatives[Number(answer.index)];
  const note = cleanText(answer.note, 250);
  if (!next || !Number.isInteger(answer.index) || !safeText(note) || emergencyWords.test(note) || restrictedPractice.test(note) || answer.minutes !== original.minutes
    || (condition === "用具なし" && /板|ビート|用具|道具|ボール|浮き輪|フィン|プルブイ|パドル|チューブ/.test(next.name + note))) throw new Unavailable();
  const example = answer.exampleIndex === undefined ? undefined : examples[Number(answer.exampleIndex)];
  if (answer.exampleIndex !== undefined && (!example || !Number.isInteger(answer.exampleIndex))) throw new Unavailable();
  const replaced = { ...next, minutes: original.minutes, note, ...(original.focus ? { focus: true, focusLabel: original.focusLabel } : {}),
    ...(example ? { idea: example.id } : {}) };
  const rounds = plan.rounds.map((items, i) => {
    if (i !== round - 1) return items;
    return items.map((item, j) => {
      if (j === index) return replaced;
      if (original.focus && item.name === "重点の復習") return { ...item, href: next.href, category: next.category };
      return item;
    });
  });
  return validPlan({ ...plan, rounds });
}
