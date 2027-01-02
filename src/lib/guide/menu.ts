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
  review?: string;
  alternative?: string;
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
  return { items, free: linkedExercise(free) };
}

function focusFor(input: Settings, items: Practice[]) {
  const terms = searchTerms(input.focus === "クロールの息継ぎ" ? "息継ぎ" : input.focus);
  const selected = items.find(item => item.name === input.focus) ?? items.find(item => item.name.includes(input.focus))
    ?? terms.flatMap(term => items.filter(item => term && item.name.includes(term)))[0];
  if (!selected) throw new Unavailable("重点に合う公式の練習例がありません。別の重点を選んでください。");
  return selected;
}

// Each method has a short cue for the next lesson, the activity, and an
// optional easier version. The article remains the source for instructions.
type Method = [cue: string, activity: string, alternative?: string];
const practiceMethods: [RegExp, Method[]][] = [
  [/顔つけ|顔付け/, [
    ["手で頬を濡らす", "自分ですくった水を頬につけ、左右で感触を比べます。"],
    ["口で泡を出す", "口を水につけ、息を吐いて水面に泡を作ります。", "顔を上げたまま手のひらの水に息を吹きかけます。"],
    ["水面のおもちゃを動かす", "水面のおもちゃに息を吹きかけ、目印まで動かします。"],
    ["水中で指の数を見る", "顔を水につけ、コーチが水中で出した指の数を当てます。", "水面の上で指の数を当てます。"],
  ]],
  [/バタ足/, [
    ["板キック", "板を持ち、足先で水面に小さな波を作ります。", "プールの縁に腰かけて足を動かします。"],
    ["合図でキックを変える", "合図でキックを強くしたり弱くしたりして、波の大きさを変えます。"],
    ["腰かけキック", "縁に腰かけ、足首をゆるめて左右の足で交互に水を押します。"],
    ["サイドキック", "板を持って横向きにけり、うつ伏せに戻して足の力みを比べます。", "楽にキックできる姿勢に戻ります。"],
    ["おもちゃを取りに行く", "近くに浮かべたおもちゃまで板キックで進み、手で取ります。", "おもちゃを手の届く位置に近づけます。"],
  ]],
  [/ラッコ|背浮き/, [
    ["仰向けで天井を見る", "体を支え、仰向けで天井の目印を探します。", "背中を支えたまま少しずつ上を向きます。"],
    ["お山座り", "体を支え、お山座りから足を伸ばして浮き方を比べます。"],
    ["手を広げて浮く", "体を支え、仰向けで両手を広げて手のひらで水を押します。"],
  ]],
  [/ボビング|水中ジャンプ/, [
    ["小さなジャンプ", "足が着く深さで間隔をあけ、膝を曲げて小さく跳びます。", "足を着けたまま膝を曲げ伸ばしします。"],
    ["手を上げて跳ぶ", "足が着く深さで間隔をあけ、合図に合わせて手を上げて跳びます。"],
    ["向きを変えて跳ぶ", "足が着く深さで間隔をあけ、跳ぶたびに向きを少し変えます。"],
  ]],
  [/^クジラ$/, [
    ["手の動き", "手を動かす向きを変え、動かしやすい向きを確かめます。"],
    ["足と体の向き", "足の動きと体の向きを見て、浮上後に本人と振り返ります。"],
    ["自分で選んだ動き", "手か足を本人が選んで動かし、浮上後にどちらが動かしやすかったか聞きます。"],
  ]],
  [/背面キック/, [
    ["板を持つ位置", "板をお腹と頭側に持ち替え、姿勢を比べます。"],
    ["小さな波を作る", "膝の裏をゆるめ、足先で小さな波を作ります。"],
    ["天井の線に沿って進む", "天井の線に沿って進み、壁の手前でコーチの合図で止まります。"],
    ["両腕の位置を変える", "腕を体の横と頭の上に置き、腰の浮き方を比べます。", "板をお腹に置いて試します。"],
  ]],
  [/30mクロール/, [
    ["帰りの最初の息継ぎ", "折り返したら、帰りの最初の息継ぎで顔の向きを確かめます。"],
    ["帰りの腕の速さ", "行きと帰りの腕の速さを比べ、帰りも同じリズムで回します。"],
    ["帰りのキック", "帰りはキックを小さくし、息継ぎしやすいか比べます。", "片道ずつ休んで試します。"],
  ]],
  [/息継ぎ|呼吸|ブレス/, [
    ["水中で息を吐く", "水中で息を吐き、顔を横に向けて吸う流れを繰り返します。"],
    ["横を向くタイミング", "腕をゆっくり回し、手が水を押すときに顔を横に向けます。"],
    ["顔を戻すタイミング", "息を吸ったら、回した手が水に入る前に顔を戻します。", "立った姿勢で腕と顔の動きを合わせます。"],
  ]],
  [/クロール/, [
    ["前の手の位置", "息継ぎで前の手が沈む瞬間を見て、手を前に残して泳ぎます。"],
    ["手と足の速さ", "足は速く、腕はゆっくり回して進みます。"],
    ["片手クロール", "片手を前に伸ばし、反対の手だけで水をかきます。左右を替えて試します。", "板に片手を置いて試します。"],
    ["手の入水位置", "肩の前に手を入れ、左右の手が体の中心を越えないように泳ぎます。"],
  ]],
  [/^潜水$/, [
    ["浮き方", "本人のタイミングで短く潜り、余裕のあるうちに浮上。浮き方の違いを聞きます。"],
    ["体の向き", "短く潜って体の向きを変え、すぐ浮上。呼吸が整ってから動きの違いを聞きます。"],
    ["けのびの姿勢", "壁をけって体を伸ばし、短く潜ってすぐ浮上。姿勢と進み方の変化を聞きます。"],
  ]],
  [/平泳ぎ/, [
    ["かかとジャンプ", "足が着く場所で間隔をあけ、かかとジャンプで足裏に水が当たる感覚を確かめます。"],
    ["胸の前で手を返す", "横にした板を目印に手をかく幅を決め、胸の前で手を返します。"],
    ["手と足の順番", "かいて、けって、伸びる順番で泳ぎ、手足の動きを合わせます。"],
  ]],
  [/背泳ぎ/, [
    ["天井の線を目印に泳ぐ", "天井の線を目印にし、腕を回しても進む方向が変わらないか見ます。"],
    ["腕を回す位置", "目の上を通ってバンザイするように腕を回します。"],
    ["左右の腕の連動", "片方の腕が戻る間も反対の腕で水をかき続けます。"],
  ]],
  [/バタフライ/, [
    ["気をつけの姿勢でキック", "水面で気をつけの姿勢を取り、両足をそろえてキックします。"],
    ["ジャンプバタフライ", "足が着く場所で横に間隔をあけ、軽く跳んで両腕を回すジャンプバタフライを試します。", "立ったまま腕を回します。"],
    ["2回のキックの強弱", "手の入水で弱く、水を押すときに強くキックします。"],
  ]],
  [/ターン/, [
    ["壁にタッチして向きを変える", "壁にタッチして向きを変え、足を壁につけます。"],
    ["回った後の目印", "回った後に見る目印を決め、進む方向を確かめます。"],
    ["壁をける姿勢", "壁に足をつけたら両手をそろえ、体を伸ばして壁をけります。"],
  ]],
];

function practiceFor(item: Practice, turn: number, pair?: number, repeat = false): Practice {
  if (item.name === "十二泳法") {
    const previous = turn + (pair ?? 0) * 2;
    const current = previous + Number(repeat);
    const name = combination(strokes[Math.floor(current / 3) % strokes.length], current);
    return { ...item, name, ...(repeat && {
      review: combination(strokes[Math.floor(previous / 3) % strokes.length], previous),
      practice: "手と足の組み合わせを変え、動きを合わせます。",
    }) };
  }
  const methods = practiceMethods.find(([pattern]) => pattern.test(item.name))?.[1] ?? [
    ["見本で試した動き", "見本から一つ動きを選び、試してみます。"],
    ["本人が選んだ動き", "本人が変えたいところを選び、いつもの泳ぎと比べます。"],
  ];
  // Select an entire progression before picking the current lesson. For
  // three activities the first can lead to either of the other two.
  const sequences = methods.length === 3 ? [[0, 1], [0, 2], [1, 2]]
    : methods.length === 4 ? [[0, 1], [2, 3]]
    : methods.length === 5 ? [[0, 1], [3, 4], [2, 3]]
    : [[0, 1], [1, 0]];
  const [start, next] = pair === undefined ? [turn % methods.length, 0] : sequences[(turn + pair) % sequences.length];
  const [, practice, alternative] = methods[repeat ? next : start];
  const result = { ...item, practice, ...(alternative && { alternative }) };
  if (!repeat) return result;
  const cue = methods[start][0];
  // Recall the previous movement on deck without adding another dive.
  const review = practiceSafety(item.name) ? "プールサイドで" + cue + "を振り返る" : cue;
  return { ...result, review };
}

export function reviewMinutes(minutes: number) {
  return Math.min(2, Math.floor(minutes / 2));
}

export function buildPlan(input: Settings, snapshot: ManualSnapshot, proposal?: Proposal, idea?: Post,
  variant = 0): Plan {
  const allowedPractice = practiceSafety(input.focus) && focusOptions[input.course].includes(input.focus);
  if (!allowedPractice && emergencySearch(input.focus, snapshot)) throw new Unavailable("公式マニュアルで安全上の注意と対応を確認してください。");
  const { items, free } = practicePool(snapshot, input);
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
    // Advance within each pair by one method, even when a closure skips a week.
    const repeat = index % 2 === 1;
    const turn = fixed ? startDay + variant : firstDay + variant;
    const practice = practiceFor(focus, turn, input.count === 1 ? undefined : pair, repeat);
    const others = items.filter(item => item !== focus);
    const supports = others.filter(item => item.category !== focus.category);
    const first = supports[(day + variant) % supports.length];
    const remaining = others.filter(item => item.href !== first.href);
    const second = remaining[(Math.floor(day / 7) + Math.floor(variant / supports.length)) % remaining.length];
    const firstPractice = practiceFor(first, day + variant + 1);
    const secondPractice = practiceFor(second, day + variant + 2);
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
      if (exercise.review !== undefined) {
        if (!exercise.focus || exercise.minutes < 2) throw new BadInput();
        cleanText(exercise.review, 250);
      }
      if (exercise.alternative !== undefined) cleanText(exercise.alternative, 200);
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
    ...(original.review ? { review: original.review } : {}), ...(example ? { idea: example.id } : {}) };
  const rounds = plan.rounds.map((items, i) => {
    if (i === round && original.focus) {
      return items.map(item => item.review ? { ...item, review: next.name } : item);
    }
    if (i !== round - 1) return items;
    return items.map((item, j) => {
      if (j === index) return replaced;
      if (original.focus && item.name === "重点の復習") return { ...item, href: next.href, category: next.category };
      return item;
    });
  });
  return validPlan({ ...plan, rounds });
}
