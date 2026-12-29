import type { ManualBlock, ManualPage, ManualSnapshot } from "@/src/types/manual";
import { blockAnchorId } from "@/src/lib/manuals/presentation";

export type SearchExcerptPart = { text: string; highlighted: boolean };
export type ManualSearchResult = {
  page: ManualPage;
  score: number;
  matchedIn: "title" | "heading" | "multiple" | "body";
  excerpt: string;
  excerptParts: SearchExcerptPart[];
  targetAnchorId?: string;
};

export function normalizeSearchText(value: string): string {
  return value.normalize("NFKC").toLocaleLowerCase("ja-JP").replace(/\s+/g, " ").trim();
}

function queryTerms(query: string): string[] {
  return [...new Set(normalizeSearchText(query).split(" ").filter(Boolean))];
}

type NormalizedPageFields = {
  title: string;
  headings: string;
  body: string;
  combined: string;
};

const normalizedPageFieldsCache = new WeakMap<ManualSnapshot, Map<ManualPage, NormalizedPageFields>>();

function normalizedPageFields(snapshot: ManualSnapshot, page: ManualPage): NormalizedPageFields {
  let cache = normalizedPageFieldsCache.get(snapshot);
  if (!cache) {
    cache = new Map();
    normalizedPageFieldsCache.set(snapshot, cache);
  }
  const cached = cache.get(page);
  if (cached) return cached;

  const title = `${page.title} ${page.breadcrumbs.map((crumb) => crumb.title).join(" ")}`;
  const headings = page.headings.map((heading) => heading.text).join(" ");
  const body = page.plainText;
  const fields = {
    title: normalizeSearchText(title),
    headings: normalizeSearchText(headings),
    body: normalizeSearchText(body),
    combined: normalizeSearchText(`${title}\n${headings}\n${body}`),
  };
  cache.set(page, fields);
  return fields;
}

function includesAll(value: string, terms: string[]): boolean {
  return terms.every((term) => value.includes(term));
}

function textForBlock(block: ManualBlock): string {
  if ("richText" in block) return block.richText.map((part) => part.text).join("");
  if (block.type === "table_row") return block.cells.map((cell) => cell.map((part) => part.text).join("")).join(" ");
  if (block.type === "bookmark") return block.caption.map((part) => part.text).join(" ");
  if (block.type === "image" || block.type === "video" || block.type === "file" || block.type === "pdf") {
    return block.media.caption.map((part) => part.text).join(" ");
  }
  if (block.type === "child_page" || block.type === "child_database") return block.title;
  if (block.type === "link_to_page") return block.title ?? "";
  return "";
}

function findBodyTarget(blocks: ManualBlock[], terms: string[]): ManualBlock | undefined {
  let firstPartial: ManualBlock | undefined;
  for (const block of blocks) {
    const normalized = normalizeSearchText(textForBlock(block));
    if (terms.length && includesAll(normalized, terms)) return block;
    if (!firstPartial && terms.some((term) => normalized.includes(term))) firstPartial = block;
    const child = findBodyTarget(block.children, terms);
    if (child) return child;
  }
  return firstPartial;
}

type NormalizedCharacter = { start: number; end: number };

function normalizedCharacters(value: string): { value: string; map: NormalizedCharacter[] } {
  let normalized = "";
  const map: NormalizedCharacter[] = [];
  let offset = 0;
  for (const character of value) {
    const start = offset;
    offset += character.length;
    const converted = character.normalize("NFKC").toLocaleLowerCase("ja-JP");
    normalized += converted;
    for (let index = 0; index < converted.length; index += 1) {
      map.push({ start, end: offset });
    }
  }
  return { value: normalized, map };
}

export function highlightSearchText(value: string, terms: string[]): SearchExcerptPart[] {
  const normalized = normalizedCharacters(value);
  const ranges: Array<[number, number]> = [];
  for (const term of terms) {
    let from = 0;
    while (from < normalized.value.length) {
      const index = normalized.value.indexOf(term, from);
      if (index < 0) break;
      const first = normalized.map[index];
      const last = normalized.map[index + term.length - 1];
      if (first && last) ranges.push([first.start, last.end]);
      from = index + Math.max(term.length, 1);
    }
  }
  const merged = ranges.sort((a, b) => a[0] - b[0]).reduce<Array<[number, number]>>((all, range) => {
    const last = all.at(-1);
    if (last && range[0] <= last[1]) last[1] = Math.max(last[1], range[1]);
    else all.push(range);
    return all;
  }, []);
  if (!merged.length) return [{ text: value, highlighted: false }];
  const parts: SearchExcerptPart[] = [];
  let cursor = 0;
  for (const [start, end] of merged) {
    if (start > cursor) parts.push({ text: value.slice(cursor, start), highlighted: false });
    parts.push({ text: value.slice(start, end), highlighted: true });
    cursor = end;
  }
  if (cursor < value.length) parts.push({ text: value.slice(cursor), highlighted: false });
  return parts;
}

function excerptFor(text: string, terms: string[]): string {
  const normalized = normalizedCharacters(text);
  const normalizedIndex = terms
    .map((term) => normalized.value.indexOf(term))
    .find((index) => index >= 0) ?? 0;
  const originalIndex = normalized.map[normalizedIndex]?.start ?? 0;
  const start = Math.max(0, originalIndex - 36);
  const end = Math.min(text.length, originalIndex + 120);
  return `${start > 0 ? "…" : ""}${text.slice(start, end)}${end < text.length ? "…" : ""}`;
}

/** Japanese partial-match search. All terms must be present; title then heading then body wins. */
function searchWithTerms(snapshot: ManualSnapshot, terms: string[], limit: number): ManualSearchResult[] {
  if (!terms.length) return [];
  return snapshot.pages
    .flatMap((page) => {
      const title = `${page.title} ${page.breadcrumbs.map((crumb) => crumb.title).join(" ")}`;
      const headings = page.headings.map((heading) => heading.text).join(" ");
      const body = page.plainText;
      const normalized = normalizedPageFields(snapshot, page);
      const inTitle = includesAll(normalized.title, terms);
      const inHeadings = includesAll(normalized.headings, terms);
      const inBody = includesAll(normalized.body, terms);
      const inCombined = includesAll(normalized.combined, terms);
      if (!inCombined) return [];
      const matchedHeading = page.headings.find((heading) =>
        includesAll(normalizeSearchText(heading.text), terms),
      );
      const bodyTarget = matchedHeading ? undefined : findBodyTarget(page.blocks, terms);
      const matchedIn: ManualSearchResult["matchedIn"] = inTitle
        ? "title"
        : inHeadings
          ? "heading"
          : inBody
            ? "body"
            : "multiple";
      const source = matchedIn === "title"
        ? title
        : matchedIn === "heading"
          ? headings
          : matchedIn === "body"
            ? body
            : `${title}\n${headings}\n${body}`;
      const excerpt = excerptFor(source, terms);
      return [{
        page,
        score: inTitle ? 300 : inHeadings ? 200 : matchedIn === "multiple" ? 150 : 100,
        matchedIn,
        excerpt,
        excerptParts: highlightSearchText(excerpt, terms),
          ...(matchedHeading || bodyTarget
            ? { targetAnchorId: blockAnchorId((matchedHeading ?? bodyTarget)!.id) }
            : {}),
      }];
    })
    .sort((a, b) => b.score - a.score || a.page.title.localeCompare(b.page.title, "ja-JP"))
    .slice(0, limit);
}

const SEARCH_PHRASE_FALLBACKS: ReadonlyArray<{ phrase: string; alternatives: readonly string[] }> = [
  { phrase: "顔を水につけるのが怖い", alternatives: ["顔つけ", "顔をつける", "水に顔"] },
  { phrase: "息継ぎで前の手が沈む", alternatives: ["クロール", "息継ぎ", "前の手"] },
];

/** Japanese partial-match search. All terms must be present; title then heading then body wins. */
export function searchManual(snapshot: ManualSnapshot, query: string, limit = 30): ManualSearchResult[] {
  const direct = searchWithTerms(snapshot, queryTerms(query), limit);
  if (direct.length) return direct;
  const normalizedQuery = normalizeSearchText(query);
  const fallback = SEARCH_PHRASE_FALLBACKS.find((item) => item.phrase === normalizedQuery);
  if (!fallback) return [];
  for (const alternative of fallback.alternatives) {
    const results = searchWithTerms(snapshot, queryTerms(alternative), limit);
    if (results.length) return results;
  }
  return [];
}
