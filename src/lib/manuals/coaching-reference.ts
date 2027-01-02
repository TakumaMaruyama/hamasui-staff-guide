import { mediaHref } from "./media";
import { richTextToPlainText } from "../notion/transform";
import type { ManualBlock, ManualMediaBlock, ManualPage, ManualSnapshot } from "@/src/types/manual";

export const COACHING_REFERENCE_FILES = [
  { name: "hs-v4-policy.svg", alt: "はまスイの指導哲学" },
  { name: "hs-v4-map.svg", alt: "昇級・指導内容マップ" },
  { name: "hs-v4-intro.svg", alt: "初級コースの指導資料" },
  { name: "hs-v4-middle.svg", alt: "中級コースの指導資料" },
  { name: "hs-v4-upper.svg", alt: "上級コースの指導資料" },
  { name: "hs-v4-team.svg", alt: "チャレンジコースの指導資料" },
] as const;

export type CoachingReferenceAsset = {
  name: (typeof COACHING_REFERENCE_FILES)[number]["name"];
  alt: string;
  src?: string;
  caption?: string;
  page?: Pick<ManualPage, "slug" | "title">;
};

function walk(blocks: ManualBlock[]): ManualBlock[] {
  return blocks.flatMap((block) => [block, ...walk(block.children)]);
}

function filenames(block: ManualMediaBlock): string[] {
  const candidates = [block.media.name, block.media.url].filter((value): value is string => Boolean(value));
  return candidates.flatMap((candidate) => {
    const result = [candidate.split(/[?#]/, 1)[0] ?? candidate];
    try {
      const url = new URL(candidate);
      result.push(decodeURIComponent(url.pathname.split("/").at(-1) ?? ""));
      for (const key of ["filename", "name", "download"]) {
        const value = url.searchParams.get(key);
        if (value) result.push(value);
      }
    } catch {
      // Notion can return a plain filename instead of a URL.
    }
    return result.map((value) => value.split("/").at(-1)?.toLowerCase() ?? "");
  });
}

export function coachingReferenceName(block: ManualMediaBlock) {
  const names = filenames(block);
  if (names.includes("hs-v4-mapcopy.svg")) return "hs-v4-mapcopy.svg";
  return COACHING_REFERENCE_FILES.find(asset => names.includes(asset.name))?.name;
}

export function coachingReferenceAssets(snapshot: ManualSnapshot): CoachingReferenceAsset[] {
  const images = snapshot.pages.flatMap((page) => walk(page.blocks).flatMap((block) =>
    block.type === "image" ? [{ page, block }] : [],
  ));
  return COACHING_REFERENCE_FILES.map((reference) => {
    const found = (reference.name === "hs-v4-map.svg"
      ? images.find(({ block }) => filenames(block).includes("hs-v4-mapcopy.svg"))
      : undefined) ?? images.find(({ block }) => filenames(block).includes(reference.name));
    return {
      ...reference,
      ...(found?.block.media.url ? { src: mediaHref(found.block, found.page.slug) } : {}),
      ...(found ? { caption: richTextToPlainText(found.block.media.caption).trim() || undefined } : {}),
      ...(found ? { page: { slug: found.page.slug, title: found.page.title } } : {}),
    };
  });
}
