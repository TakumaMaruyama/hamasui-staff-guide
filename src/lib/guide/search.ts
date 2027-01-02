import type { ManualSnapshot } from "@/src/types/manual";
import { normalizeSearchText, searchManual } from "@/src/lib/search";
import { practiceAnchors, registeredMethods } from "./practice-methods";
import { undoWindow, type Post } from "./records";

const aliases: [RegExp, ...string[]][] = [
  [/昇級|進級|級が上が|次の級|クラスが上が/, "昇級", "進級", "指導内容"],
  [/ヘルパー(?:無し|なし|を外|を取)/, "ヘルパー無し", "ヘルパーなし"],
  [/初日|初出勤|初めての勤務|初めて(?:の)?出勤/, "初日の流れ", "新人スタッフ"],
  [/新人|研修/, "新人研修", "研修", "新人スタッフ"],
  [/マンネリ|指導ネタ|練習のネタ|練習が単調/, "指導ネタ", "練習のバリエーション"],
  [/保護者|苦情|クレーム/, "保護者対応", "苦情"],
  [/帰り(?:まで|が|も|に)|往復|30m/, "30mクロール", "帰り"],
  [/足の甲|あおり足|カエル足|かえる足|平泳ぎ/, "平泳ぎ", "あおり足"],
  [/119|110|救急車|警察|通報/, "緊急時対応"],
  [/仰向け|あおむけ|背浮き|ラッコ|背中を水|背中が沈む/, "ラッコ", "背浮き", "仰向け"],
  [/前の手|前の腕|顔を横|頭が上が|頭を上げ|顔が上が|顔を上げ/, "クロール", "息継ぎ"],
  [/息継ぎ|息つぎ|息を吸|息が続か|呼吸|ブレス/, "息継ぎ", "クロール", "呼吸", "ブレス"],
  [/背面|背中でキック|上を向いてキック/, "背面キック"],
  [/ばた足|バタ足|キック|膝が曲が|膝を曲げ|ひざが曲が|足が沈む|足が動か|水しぶき/, "バタ足", "キック"],
  [/けのび|蹴伸び|け伸び/, "けのび", "け伸び"],
  [/顔つけ|顔付け|顔をつけ|顔を水|顔がつけ|顔が濡|顔に水|水が怖|水を怖|水に顔|鼻に水|目を開け/, "顔つけ", "顔付け", "顔をつけ"],
  [/水中ジャンプ|ボビング|ジャンプ|跳ねる/, "ボビング", "水中ジャンプ"],
  [/バタフライ|ドルフィン|うねり/, "バタフライ"],
  [/壁を蹴|壁をけ|折り返|ターン/, "ターン"],
];

export function searchTerms(query: string) {
  const word = normalizeSearchText(query);
  const terms = [word];
  for (const [pattern, ...words] of aliases) if (pattern.test(word)) terms.push(...words);
  if (/進級|昇級/.test(word)) {
    const equivalent = word.replace(/進級/g, "昇級");
    terms.push(equivalent, equivalent.replace(/昇級/g, "進級"));
    terms.push(equivalent.replace(/(初級|中級|上級|チャレンジ)(?!コース)/g, "$1コース"));
  }
  if (consultation(word) || word.length >= 6 || /[0-9]+m/.test(word)) {
    terms.push(...word.split(/[\s、。？?！!]|(?:で|が|に|を|は|の(?=前半|後半|途中)|どう|する|したい|伝える|教える)/)
      .filter(part => part.length >= 2 && !/^(子ども|子供|コーチ|教え方|ですか|ください|したら|怖い|苦手|できない|なとき|とき|どうすれば)$/.test(part)));
  }
  return [...new Set(terms.filter(Boolean))];
}

export function consultation(value: string) {
  return /[?？]|どう|教えて|困って|できない|苦手|怖い|伝えたい|したい|なぜ|どんな|どうすれば/.test(value);
}

export const emergencyWords = /安全|緊急|事故|心肺|救命|溺水|溺れ|おぼれ|(?<!向|つ)けが|怪我|負傷|熱中症|急変|避難|災害|地震|火災|救急|救助|心停止|呼吸停止|呼吸がない|呼吸していない|意識がない|意識を失|反応がない|息がない|息をしていない|(?:息|呼吸)(?:が|を)?(?:できない|出来ない|できなく|出来なく|苦しい)|呼吸困難|出血|不審者|119|110|通報|CPR|AED/i;
export const restrictedPractice = /潜水|潜る|潜り|もぐる|もぐり|クジラ|くじら|鯨|ヘルパー(?:無し|なし|を外|を取)|息を止め|息止め|飛び込|飛込|長く息を|過呼吸/;

export function safetyPage(page: ManualSnapshot["pages"][number]) {
  return emergencyWords.test(page.title) || page.breadcrumbs.some(crumb => emergencyWords.test(crumb.title));
}

export function emergencySearch(query: string, snapshot: ManualSnapshot) {
  const word = normalizeSearchText(query);
  if (!word) return false;
  if (emergencyWords.test(word) || restrictedPractice.test(word)) return true;
  // Only the original query can trigger a safety route. An alias such as 呼吸
  // may also occur in a first-aid article and must not change the intent.
  return snapshot.pages.some(page => safetyPage(page) && normalizeSearchText(page.title).includes(word) &&
    !/呼吸|息|手|顔|頭|水|足|泳/.test(word));
}

function practiceTerm(value: string) {
  return normalizeSearchText(value)
    .replace(/[ァ-ヶ]/g, letter => String.fromCharCode(letter.charCodeAt(0) - 0x60))
    .replace(/\s+/g, "").replace(/腰掛け/g, "腰かけ").replace(/片腕/g, "片手")
    .replace(/踵/g, "かかと").replace(/びーと板/g, "板")
    .replace(/玩具/g, "おもちゃ")
    .replace(/息つぎ/g, "息継ぎ").replace(/け伸び|蹴伸び/g, "けのび")
    .replace(/(練習例|練習|のやり方)$/, "");
}

export function officialSearch(snapshot: ManualSnapshot, query: string) {
  const entries = new Map<string, ReturnType<typeof searchManual>[number]>();
  const terms = searchTerms(query);
  const emergency = emergencySearch(query, snapshot);
  const urgent = emergencyWords.test(normalizeSearchText(query));
  // Match registered names before general prose, even in a body-free index.
  // If the article changed, keep the article link without guessing a target.
  const term = practiceTerm(query);
  if (!emergency && term.length >= 2) {
    for (const page of snapshot.pages) {
      const methods = registeredMethods(page.title);
      if (!methods || safetyPage(page)) continue;
      if (restrictedPractice.test(page.title) && !page.headings.some(heading => heading.text === "安全上の注意")) continue;
      const exact = methods.findIndex(([name]) => practiceTerm(name) === term);
      const index = exact >= 0 ? exact : methods.findIndex(([name]) => practiceTerm(name).includes(term));
      if (index < 0) continue;
      const name = methods[index][0];
      const anchor = practiceAnchors(page)?.[index];
      entries.set(page.id, {
        page, score: exact >= 0 ? 2200 : 1700, matchedIn: "heading", excerpt: name,
        excerptParts: [{ text: name, highlighted: true }],
        ...(anchor && { targetAnchorId: anchor }),
      });
    }
  }
  const promotion = /昇級|進級|級が上が|次の級|クラスが上が/.test(query);
  const situation = terms.length > 1 && !emergency;
  const priority = aliases.find(([pattern]) => pattern.test(terms[0]))?.[1];
  // A symptom usually points to the main technique article. A stated distance
  // or a promotion question should keep its more specific result.
  const preferTechnique = situation && !promotion && !/\d+\s*(?:m|メートル)|往復|帰り/.test(terms[0]);
  for (const [index, term] of terms.entries()) {
    for (const result of searchManual(snapshot, term)) {
      const page = result.page;
      if (!emergency && (safetyPage(page) || restrictedPractice.test(page.title))) continue;
      const title = normalizeSearchText(page.title);
      const body = normalizeSearchText(page.plainText);
      let score = title === term ? 400 : title.includes(term) ? 300 : result.score;
      if (index === 0) score += 500;
      if (priority && title.includes(priority) && situation) score += 120;
      if (preferTechnique && title === priority) score += 300;
      if (promotion && (title === "指導内容" || /昇級|進級/.test(title))) score += 400;
      if (promotion && page.headings.some(heading => terms.includes(normalizeSearchText(heading.text)))) {
        score += title.endsWith("コース") ? 1800 : 1000;
      }
      if (situation && page.headings.some(heading => heading.text.includes("こんなときは"))) {
        score += 100;
        score += terms.filter(word => word.length > 1 && body.includes(word)).length * 30;
      }
      if (urgent && safetyPage(page)) score += 1000;
      if (restrictedPractice.test(query) && !urgent && terms.some(word => title === word)) score += 500;
      if (terms.length > 2 && terms.slice(1).every(word => title.includes(word) || body.includes(word))) score += 300;
      if (score > (entries.get(page.id)?.score ?? 0)) entries.set(page.id, { ...result, score });
    }
  }
  return [...entries.values()].sort((a, b) => b.score - a.score).slice(0, 30);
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
  "前の手", "沈む", "沈んで", "横", "向ける", "向けた",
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
function excerpt(body: string, query: string) {
  const normalized = normalizeSearchText(body);
  const index = searchTerms(query).map(term => normalized.indexOf(term)).find(value => value >= 0) ?? 0;
  return body.slice(Math.max(0, index - 40), index + 100);
}

export function evidence(snapshot: ManualSnapshot, posts: Post[], query: string, now: number) {
  if (emergencySearch(query, snapshot)) return [];
  const official = officialSearch(snapshot, query).flatMap(item => {
    if (restrictedPractice.test(item.page.title)) return [];
    const terms = searchTerms(query);
    const lines = [item.page.title, ...item.page.headings.map(heading => heading.text), ...item.page.plainText.split(/[\n。]/)];
    const passages = lines.filter(line => !restrictedPractice.test(line) && safePassage(line) && terms.some(term => normalizeSearchText(line).includes(term)));
    if (!passages.length) return [];
    return [{
      id: item.page.id, label: item.page.title, excerpt: [...new Set(passages)].join("。").slice(0, 180), official: true,
      href: "/manual/" + encodeURIComponent(item.page.slug) + (item.targetAnchorId ? "#" + item.targetAnchorId : ""),
    }];
  }).slice(0, 5);
  const practice = staffSearch(posts, query).filter(row => now - Date.parse(row.created) >= undoWindow && !emergencyWords.test(row.body) &&
    !restrictedPractice.test(row.body) && safePassage(row.body) && (!row.parent || posts.some(root => root.id === row.parent && now - Date.parse(root.created) >= undoWindow)))
    .slice(0, 4).map(row => ({
      id: row.id, label: row.kind === "返信" ? "試した結果" : row.kind, excerpt: excerpt(row.body, query), official: false,
      href: "/ideas?topic=" + encodeURIComponent(row.parent || row.id) + "#" + row.id,
    }));
  return [...official, ...practice];
}
