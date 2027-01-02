import type { ManualSnapshot } from "@/src/types/manual";
import { notionPageIdFromHref } from "@/src/lib/manuals/notion-page-links";
import { blockAnchorId, plainTextForBlock } from "@/src/lib/manuals/presentation";
import { normalizeSearchText } from "@/src/lib/search";
import { emergencyWords, restrictedPractice } from "./safety-terms";

export const fields = ["子どもの泳ぎ", "教え方", "クラス運営", "保護者対応"] as const;
export type Field = typeof fields[number];
export type Concern = {
  id: string;
  field: Field;
  topic: string;
  question: string;
  answer: string;
  urgent: boolean;
  links: { title: string; href: string }[];
};

const compact = (id: string) => id.replaceAll("-", "").toLowerCase();

export function concernSources(snapshot: ManualSnapshot) {
  return fields.flatMap(field => {
    const source = snapshot.pages.find(page => page.title.trim() === "悩みから探す｜" + field);
    return source ? [{ field, source }] : [];
  });
}

export function concernsFrom(snapshot: ManualSnapshot) {
  const pages = new Map(snapshot.pages.map(page => [compact(page.id), page]));
  const result: Concern[] = [];
  for (const { field, source } of concernSources(snapshot)) {
    let topic = "";
    for (const [i, block] of source.blocks.entries()) {
      if (block.type === "heading_2") topic = plainTextForBlock(block).trim();
      if (block.type === "heading_1") topic = "";
      if (!topic || block.type !== "heading_3") continue;
      const answerBlock = source.blocks[i + 1];
      const references = source.blocks[i + 2];
      if (answerBlock?.type !== "paragraph" || references?.type !== "paragraph") continue;
      const question = plainTextForBlock(block).trim();
      const answer = plainTextForBlock(answerBlock).trim();
      if (!question || !answer) continue;
      const links = references.richText.flatMap(part => {
        const id = part.pageId ?? notionPageIdFromHref(part.href);
        const page = id && pages.get(compact(id));
        if (!page || page.id === source.id) return [];
        const anchor = part.href?.split("#")[1];
        const heading = anchor && page.headings.find(item => compact(item.id) === compact(anchor));
        return [{
          title: page.title,
          href: "/manual/" + encodeURIComponent(page.slug) + (heading ? "#" + blockAnchorId(heading.id) : ""),
        }];
      });
      const expected = references.richText.filter(part => part.pageId || notionPageIdFromHref(part.href)).length;
      if (!links.length || links.length !== expected) continue;
      const urgent = emergencyWords.test(question + answer) || restrictedPractice.test(topic + question)
        || links.some(link => link.title === "緊急時対応");
      result.push({ id: block.id, field, topic, question, answer, urgent, links });
    }
  }
  return result;
}

function normalize(value: string) {
  return normalizeSearchText(value)
    .replace(/息つぎ|ブレス|息継ぎ/g, "息継ぎ")
    .replace(/泳力の差|レベル差|泳力差/g, "泳力差")
    .replace(/声掛け|声をかけ/g, "声かけ")
    .replace(/顔付け|顔をつけ/g, "顔つけ")
    .replace(/進級/g, "昇級")
    .replace(/クレーム/g, "苦情")
    .replace(/水なれ/g, "水慣れ")
    .replace(/くじら|鯨/g, "クジラ")
    .replace(/もぐる/g, "潜る");
}

export function findConcerns(entries: Concern[], query: string) {
  const terms = normalize(query).split(/\s+/).filter(Boolean);
  return entries.flatMap(item => {
    const title = normalize([item.topic, item.question].join(" "));
    const body = normalize([item.field, item.answer, ...item.links.map(link => link.title)].join(" "));
    if (!terms.every(term => title.includes(term) || body.includes(term))) return [];
    return [{ item, score: terms.filter(term => title.includes(term)).length }];
  }).sort((a, b) => b.score - a.score).map(({ item }) => item);
}
