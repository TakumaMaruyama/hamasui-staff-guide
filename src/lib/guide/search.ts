import type { ManualSnapshot } from "@/src/types/manual";
import { normalizeSearchText, searchManual } from "@/src/lib/search";
import { undoWindow, type Post } from "./records";

export function searchTerms(query: string) {
  const word = normalizeSearchText(query);
  const aliases = [
    [/仰向け|あおむけ|背浮き|ラッコ/, "ラッコ", "背浮き", "仰向け"],
    [/息継ぎ|息つぎ|呼吸|ブレス/, "息継ぎ", "呼吸", "ブレス"],
    [/ばた足|バタ足|キック/, "バタ足", "キック"],
    [/けのび|蹴伸び|け伸び/, "けのび", "け伸び"],
    [/顔つけ|顔付け|顔をつけ/, "顔つけ", "顔付け"],
  ] as const;
  const terms = [word];
  for (const [pattern, ...words] of aliases) if (pattern.test(word)) terms.push(...words);
  if (consultation(word)) {
    terms.push(...word.split(/[\s、。？?！!]|(?:で|が|に|を|は|の|どう|する|したい|伝える|教える|上がる)/)
      .filter(part => part.length >= 2 && !/^(子ども|子供|コーチ|教え方|ですか|ください)$/.test(part)));
  }
  return [...new Set(terms)];
}

export function consultation(value: string) {
  return /[?？]|どう|教えて|困って|できない|苦手|怖い|伝えたい|したい|なぜ|どんな|どうすれば/.test(value);
}

export function officialSearch(snapshot: ManualSnapshot, query: string) {
  const entries = new Map<string, ReturnType<typeof searchManual>[number]>();
  for (const term of searchTerms(query)) {
    for (const result of searchManual(snapshot, term)) {
      if (!entries.has(result.page.id)) entries.set(result.page.id, result);
    }
  }
  return Array.from(entries.values()).slice(0, 30);
}

export function staffSearch(posts: Post[], query: string) {
  const terms = searchTerms(query);
  return posts.filter(post => post.kind !== "改訂" && terms.some(term => normalizeSearchText(post.body).includes(term)));
}

export function safeText(value: string) {
  // A rejected passage is omitted as a unit, including its surrounding context.
  return !/[0-9０-９@＠]|https?:|[A-Za-z]{2,}|[一-龥々]{1,6}(?:さん|ちゃん|くん|君|様|先生|コーチ|選手|氏|さんの)|[ぁ-んァ-ヶ]{1,8}(?:さん|ちゃん|くん|君|様|先生)|(?:名前|氏名|住所|連絡先|メール|電話|学校|学年|小学校|中学校|高校|保護者|お母さん|お父さん|誕生日|生年月日|自宅|兄弟|姉妹|担当者|個人|家族|病歴|診断|障害|アレルギー|通院|怪我|ケガ)|(?:山田|鈴木|佐藤|田中|高橋|太郎|花子|一郎|次郎|健太|丸山)|[\uD800-\uDFFF]/u.test(value.replace(/模様|同様|様子/g, ""));
}

// A name without a suffix is indistinguishable from ordinary prose. Only forward
// passages we can account for using the swimming vocabulary and common phrasing.
const vocabulary = [
  "クロール", "バタ足", "背面キック", "キック", "息継ぎ", "息つぎ", "呼吸", "ブレス",
  "背泳ぎ", "平泳ぎ", "バタフライ", "ターン", "初級", "中級", "上級", "指導マニュアル",
  "マニュアル", "ラッコ", "クジラ", "ボビング", "背浮き", "浮き方", "仰向け", "あおむけ",
  "けのび", "け伸び", "顔つけ", "顔付け", "顔をつけ", "背中", "背面", "姿勢", "水中",
  "天井", "模様", "見上げる", "見上げ", "声かけ", "声掛け", "声をかけ", "子ども", "子供",
  "水", "頭", "顔", "足", "手", "腕", "力", "目", "口", "板", "体", "身体", "動き", "練習",
  "短い", "短く", "区間", "区切", "距離", "続け", "工夫", "繰り返", "試せ", "試す", "試し",
  "確認", "楽な", "楽に", "楽しく", "探す", "探し", "浮く", "浮き", "泳ぐ", "泳ぎ", "泳法",
  "上がる", "上げる", "上がって", "苦手", "怖い", "怖がる", "伝える", "伝え", "教える",
  "教えて", "教え方", "抜け", "最初", "一緒", "落ち着いて", "何度", "背中を水につけ",
  "リズム", "つけ", "うまく", "難しい", "簡単", "大切", "繰り返す", "方法", "コツ",
  "用具", "なし", "遊び", "声", "見本", "使う", "使わず", "安全", "緊急", "事故",
  "どう", "どんな", "なぜ", "できない", "できる", "したい", "困って", "どうすれば",
  "はじめ", "順番", "時間", "休憩", "見て", "聞く", "最後", "ゆっくり", "してみよう",
  "分ける", "分けて", "楽", "注意点", "ポイント", "進級基準", "練習方法", "基本",
  "帰り", "保つ", "入る", "見学", "浮いた", "表情", "息", "起き上がった", "後", "順に", "見る", "落ち着く",
  "楽にできている", "息が楽", "声をかける", "呼吸を確認", "深呼吸", "顔を上げる",
].sort((a, b) => b.length - a.length);
const phrases = /^(?:ている|いる|してください|しましょう|できました|てみよう|ですか|です|ます|ました|だった|になる|ない|なかった|られた|したら|した|して|する|しよう|とき|ので|だけ|から|まで|でも|やすく|ように|ため|とって|ついて|いく|ずつ|にて|にし|なる|なら|れば|ても|たら|とき|たこと|[のをがにへとでやはもかしせたりるくな子そうていま\s、。！!？?・「」『』（）()…｜|—-])/u;

export function safePassage(value: string) {
  if (!safeText(value)) return false;
  let rest = value.normalize("NFKC");
  while (rest) {
    const token = vocabulary.find(word => rest.startsWith(word)) ?? rest.match(phrases)?.[0];
    if (!token) return false;
    rest = rest.slice(token.length);
  }
  return true;
}

export type Evidence = { id: string; label: string; href: string; excerpt: string; official: boolean };
export function emergencySearch(query: string, snapshot: ManualSnapshot) {
  const safety = /安全|緊急|事故|心肺|救命|溺水|溺れ|おぼれ|(?<!向|つ)けが|怪我|熱中症|急変|避難|地震|救急|救助|心停止|呼吸停止|意識がない|出血|CPR|AED/i;
  return safety.test(query) || officialSearch(snapshot, query).some(item =>
    safety.test(item.page.title) || item.page.breadcrumbs.some(crumb => safety.test(crumb.title)));
}

function excerpt(body: string, query: string) {
  const normalized = normalizeSearchText(body);
  const index = searchTerms(query).map(term => normalized.indexOf(term)).find(value => value >= 0) ?? 0;
  return body.slice(Math.max(0, index - 40), index + 100);
}

export function evidence(snapshot: ManualSnapshot, posts: Post[], query: string, now: number) {
  const official = officialSearch(snapshot, query).flatMap(item => {
    const terms = searchTerms(query);
    const lines = [item.page.title, ...item.page.headings.map(heading => heading.text), ...item.page.plainText.split(/[\n。]/)];
    const passages = lines.filter(line => safePassage(line) && terms.some(term => normalizeSearchText(line).includes(term)));
    if (!passages.length) return [];
    return [{
      id: item.page.id, label: item.page.title, excerpt: [...new Set(passages)].join("。").slice(0, 180), official: true,
      href: "/manual/" + encodeURIComponent(item.page.slug) + (item.targetAnchorId ? "#" + item.targetAnchorId : ""),
    }];
  }).slice(0, 5);
  if (emergencySearch(query, snapshot)) return [];
  const practice = staffSearch(posts, query).filter(row => now - Date.parse(row.created) >= undoWindow &&
    safePassage(row.body) && (!row.parent || posts.some(root => root.id === row.parent && now - Date.parse(root.created) >= undoWindow)))
    .slice(0, 4).map(row => ({
      id: row.id, label: row.kind === "返信" ? "試した結果" : row.kind, excerpt: excerpt(row.body, query), official: false,
      href: "/ideas?topic=" + encodeURIComponent(row.parent || row.id) + "#" + row.id,
    }));
  return [...official, ...practice];
}
