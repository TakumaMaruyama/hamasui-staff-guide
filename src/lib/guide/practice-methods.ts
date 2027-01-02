import type { ManualPage, ManualSnapshot } from "../../types/manual";
import { blockAnchorId, plainTextForBlock } from "../manuals/presentation";
import type { CoachingCourse } from "../manuals/field-navigation";

// Each method has a short cue for the next lesson, the activity, and an
// optional easier version. The article remains the source for instructions.
type Method = [cue: string, activity: string, alternative?: string];
export const practiceMethods: [title: string, pattern: RegExp, methods: Method[]][] = [
  ["顔つけ", /顔つけ|顔付け/, [
    ["手で頬を濡らす", "自分ですくった水を頬につけ、左右で感触を比べます。"],
    ["口で泡を出す", "口を水につけ、息を吐いて水面に泡を作ります。", "顔を上げたまま手のひらの水に息を吹きかけます。"],
    ["水面のおもちゃを動かす", "水面のおもちゃに息を吹きかけ、目印まで動かします。"],
    ["水中で指の数を見る", "顔を水につけ、コーチが水中で出した指の数を当てます。", "水面の上で指の数を当てます。"],
  ]],
  ["バタ足", /バタ足/, [
    ["板キック", "板を持ち、足先で水面に小さな波を作ります。", "プールの縁に腰かけて足を動かします。"],
    ["合図でキックを変える", "合図でキックを強くしたり弱くしたりして、波の大きさを変えます。"],
    ["腰かけキック", "縁に腰かけ、足首をゆるめて左右の足で交互に水を押します。"],
    ["サイドキック", "板を持って横向きにけり、うつ伏せに戻して足の力みを比べます。", "楽にキックできる姿勢に戻ります。"],
    ["おもちゃを取りに行く", "近くに浮かべたおもちゃまで板キックで進み、手で取ります。", "おもちゃを手の届く位置に近づけます。"],
  ]],
  ["ラッコ", /ラッコ|背浮き/, [
    ["仰向けで天井を見る", "体を支え、仰向けで天井の目印を探します。", "背中を支えたまま少しずつ上を向きます。"],
    ["お山座り", "体を支え、お山座りから足を伸ばして浮き方を比べます。"],
    ["手を広げて浮く", "体を支え、仰向けで両手を広げて手のひらで水を押します。"],
  ]],
  ["ボビング（水中ジャンプ）", /ボビング|水中ジャンプ/, [
    ["小さなジャンプ", "足が着く深さで間隔をあけ、膝を曲げて小さく跳びます。", "足を着けたまま膝を曲げ伸ばしします。"],
    ["手を上げて跳ぶ", "足が着く深さで間隔をあけ、合図に合わせて手を上げて跳びます。"],
    ["向きを変えて跳ぶ", "足が着く深さで間隔をあけ、跳ぶたびに向きを少し変えます。"],
  ]],
  ["クジラ", /^クジラ$/, [
    ["手の動き", "手を動かす向きを変え、動かしやすい向きを確かめます。"],
    ["足と体の向き", "足の動きと体の向きを見て、浮上後に本人と振り返ります。"],
    ["自分で選んだ動き", "手か足を本人が選んで動かし、浮上後にどちらが動かしやすかったか聞きます。"],
  ]],
  ["背面キック", /背面キック/, [
    ["板を持つ位置", "板をお腹と頭側に持ち替え、姿勢を比べます。"],
    ["小さな波を作る", "膝の裏をゆるめ、足先で小さな波を作ります。"],
    ["天井の線に沿って進む", "天井の線に沿って進み、壁の手前でコーチの合図で止まります。"],
    ["両腕の位置を変える", "腕を体の横と頭の上に置き、腰の浮き方を比べます。", "板をお腹に置いて試します。"],
  ]],
  ["30mクロール｜帰りも息継ぎを続ける", /30mクロール/, [
    ["帰りの最初の息継ぎ", "折り返したら、帰りの最初の息継ぎで顔の向きを確かめます。"],
    ["帰りの腕の速さ", "行きと帰りの腕の速さを比べ、帰りも同じリズムで回します。"],
    ["帰りのキック", "帰りはキックを小さくし、息継ぎしやすいか比べます。", "片道ずつ休んで試します。"],
  ]],
  ["中級｜息継ぎのリズムを保つ15m", /息継ぎ|呼吸|ブレス/, [
    ["水中で息を吐く", "水中で息を吐き、顔を横に向けて吸う流れを繰り返します。"],
    ["横を向くタイミング", "腕をゆっくり回し、手が水を押すときに顔を横に向けます。"],
    ["顔を戻すタイミング", "息を吸ったら、回した手が水に入る前に顔を戻します。", "立った姿勢で腕と顔の動きを合わせます。"],
  ]],
  ["クロール", /クロール/, [
    ["前の手の位置", "息継ぎで前の手が沈む瞬間を見て、手を前に残して泳ぎます。"],
    ["手と足の速さ", "足は速く、腕はゆっくり回して進みます。"],
    ["片手クロール", "片手を前に伸ばし、反対の手だけで水をかきます。左右を替えて試します。", "板に片手を置いて試します。"],
    ["手の入水位置", "肩の前に手を入れ、左右の手が体の中心を越えないように泳ぎます。"],
  ]],
  ["潜水", /^潜水$/, [
    ["浮き方", "本人のタイミングで短く潜り、余裕のあるうちに浮上。浮き方の違いを聞きます。"],
    ["体の向き", "短く潜って体の向きを変え、すぐ浮上。呼吸が整ってから動きの違いを聞きます。"],
    ["けのびの姿勢", "壁をけって体を伸ばし、短く潜ってすぐ浮上。姿勢と進み方の変化を聞きます。"],
  ]],
  ["平泳ぎ", /平泳ぎ/, [
    ["かかとジャンプ", "足が着く場所で間隔をあけ、かかとジャンプで足裏に水が当たる感覚を確かめます。"],
    ["胸の前で手を返す", "横にした板を目印に手をかく幅を決め、胸の前で手を返します。"],
    ["手と足の順番", "かいて、けって、伸びる順番で泳ぎ、手足の動きを合わせます。"],
  ]],
  ["背泳ぎ", /背泳ぎ/, [
    ["天井の線を目印に泳ぐ", "天井の線を目印にし、腕を回しても進む方向が変わらないか見ます。"],
    ["腕を回す位置", "目の上を通ってバンザイするように腕を回します。"],
    ["左右の腕の連動", "片方の腕が戻る間も反対の腕で水をかき続けます。"],
  ]],
  ["バタフライ", /バタフライ/, [
    ["気をつけの姿勢でキック", "水面で気をつけの姿勢を取り、両足をそろえてキックします。"],
    ["ジャンプバタフライ", "足が着く場所で横に間隔をあけ、軽く跳んで両腕を回すジャンプバタフライを試します。", "立ったまま腕を回します。"],
    ["2回のキックの強弱", "手の入水で弱く、水を押すときに強くキックします。"],
  ]],
  ["ターン", /ターン/, [
    ["壁にタッチして向きを変える", "壁にタッチして向きを変え、足を壁につけます。"],
    ["回った後の目印", "回った後に見る目印を決め、進む方向を確かめます。"],
    ["壁をける姿勢", "壁に足をつけたら両手をそろえ、体を伸ばして壁をけります。"],
  ]],
];

export function registeredMethods(title: string) {
  return practiceMethods.find(([name]) => name === title)?.[2];
}

// Keep only verified block identities in the body-free startup index.
export function practiceAnchors(page: ManualPage) {
  if (page.practiceAnchors) return page.practiceAnchors;
  const methods = registeredMethods(page.title);
  if (!methods) return;
  const sections = page.blocks.filter(block => block.type === "toggle" &&
    plainTextForBlock(block).startsWith("メニューで使える練習例"));
  const section = sections[0];
  if (sections.length !== 1) return;
  // Match individual entries even when another entry was moved or edited.
  return methods.map(([name, activity]) => {
    const matches = section.children.filter(block => block.type === "numbered_list_item" &&
      plainTextForBlock(block) === name + "　" + activity);
    return matches.length === 1 ? blockAnchorId(matches[0].id) : null;
  });
}

export function practiceCoverage(snapshot: ManualSnapshot) {
  let matched = 0;
  let missing = 0;
  let changed = 0;
  for (const [title, , methods] of practiceMethods) {
    const page = snapshot.pages.find(item => item.title === title);
    if (!page) {
      missing += methods.length;
      continue;
    }
    const count = practiceAnchors(page)?.filter(Boolean).length ?? 0;
    matched += count;
    changed += methods.length - count;
  }
  return { matched, missing, changed };
}

export function sharedPractices(courses: CoachingCourse[], course: CoachingCourse) {
  const shared = course.key === "intermediate" ? ["バタ足"] : course.key === "advanced" ? ["クロール", "潜水"] : [];
  const source = courses.find(item => item.key === (course.key === "intermediate" ? "beginner" : "intermediate"));
  return (source?.pages ?? []).filter(page => shared.includes(page.title) &&
    !course.pages.some(item => item.title === page.title) &&
    (page.title !== "潜水" || page.headings.some(heading => heading.text === "安全上の注意")));
}

export function articlePracticeCount(page: ManualPage) {
  if (["クジラ", "潜水"].includes(page.title) && !page.headings.some(heading => heading.text === "安全上の注意")) return 0;
  return registeredMethods(page.title)?.length ?? 0;
}

export function practiceCount(courses: CoachingCourse[], course: CoachingCourse) {
  const pages = [...course.pages, ...sharedPractices(courses, course)];
  const unique = new Map(pages.map(page => [page.title, page]));
  return [...unique.values()].reduce((count, page) => count + articlePracticeCount(page), 0);
}
