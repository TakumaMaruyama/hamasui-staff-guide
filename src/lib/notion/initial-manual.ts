import { createHmac, timingSafeEqual } from "node:crypto";
import { readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import type { ManualBlock, ManualRichText, ManualSnapshot } from "@/src/types/manual";
import { coachingReferenceName } from "../manuals/coaching-reference";
import { coachingCourses, emergencyPage } from "../manuals/field-navigation";
import { notionPageIdFromHref } from "../manuals/notion-page-links";
import { practiceAnchors, practiceCoverage } from "../guide/practice-methods";
import { pageFromBlocks } from "./transform";

const path = ".next/server/manual-index.json";
const version = 1;
export const initialBodyLifetime = 5 * 60_000;

function text(value: string) {
  return value.replace(/(?:https?:\/\/|data:|file:)[^\s<>]+/gi, "［リンク］");
}

function richText(parts: ManualRichText[]) {
  return parts.map(({ href, pageId, ...part }) => {
    const id = pageId || notionPageIdFromHref(href);
    return { ...part, text: text(part.text), ...(id ? { pageId: id } : {}) };
  });
}

function stripLinks(block: ManualBlock): ManualBlock {
  const children = block.children.map(stripLinks);
  if ("media" in block) {
    const { caption } = block.media;
    const name = block.type === "image" ? coachingReferenceName(block) : undefined;
    return {
      ...block, children,
      media: {
        caption: richText(caption),
        ...(name ? { name } : {}),
      },
    };
  }
  if (block.type === "bookmark") {
    return { type: block.type, id: block.id, children, caption: richText(block.caption) };
  }
  if (block.type === "table_row") return { ...block, children, cells: block.cells.map(richText) };
  if (block.type === "code") return { ...block, children, richText: richText(block.richText), caption: richText(block.caption) };
  if ("richText" in block) return { ...block, children, richText: richText(block.richText) };
  if ("title" in block && block.title) return { ...block, children, title: text(block.title) };
  return { ...block, children };
}

function sign(data: string, token: string) {
  return createHmac("sha256", token).update("manual-index-v1\0").update(data).digest();
}

/** Deployment artifact. Only converted official pages belong here. */
export function writeInitialManual(snapshot: ManualSnapshot, token: string) {
  const emergency = emergencyPage(snapshot);
  const { courses } = coachingCourses(snapshot);
  if (!emergency?.plainText.trim() || courses.some(course => !course.page) ||
      !courses.some(course => course.key === "beginner" && course.pages.some(page => page.plainText.trim()))) {
    throw new Error("Incomplete manual");
  }
  const coverage = practiceCoverage(snapshot);
  if (coverage.changed || coverage.missing) console.warn("Practice catalog mismatch", coverage);
  const pages = snapshot.pages.map(page => pageFromBlocks({
    id: page.id,
    title: text(page.title),
    slug: page.slug,
    parentId: page.parentId,
    sourceParent: page.sourceParent,
    breadcrumbs: page.breadcrumbs.map(crumb => ({ ...crumb, title: text(crumb.title) })),
    lastEditedTime: page.lastEditedTime,
    blocks: page.blocks.map(stripLinks),
  }));
  const data = JSON.stringify({ version, snapshot: { rootPageId: snapshot.rootPageId, syncedAt: snapshot.syncedAt, pages } });
  if (!token || data.includes(token) || !pages.some(page => page.id === snapshot.rootPageId)) {
    throw new Error("Invalid initial manual");
  }
  const temporary = path + ".tmp";
  try {
    writeFileSync(temporary, JSON.stringify({ data, signature: sign(data, token).toString("hex") }), { mode: 0o600, flag: "wx" });
    renameSync(temporary, path);
  } finally {
    rmSync(temporary, { force: true });
  }
}

export function readInitialManual(token: string, rootPageId: string, now = Date.now()): ManualSnapshot | undefined {
  try {
    const { data, signature } = JSON.parse(readFileSync(path, "utf8"));
    if (!token || typeof data !== "string" || !/^[0-9a-f]{64}$/.test(signature)) return;
    if (!timingSafeEqual(sign(data, token), Buffer.from(signature, "hex"))) return;
    const { version: format, snapshot } = JSON.parse(data);
    if (format !== version || snapshot?.rootPageId !== rootPageId || !Array.isArray(snapshot.pages)) return;
    const syncedAt = Date.parse(snapshot.syncedAt);
    if (!Number.isFinite(syncedAt) || syncedAt > now) return;
    if (!snapshot.pages.some((page: { id: string }) => page.id === rootPageId)) return;
    return snapshot;
  } catch {
    // Ordinary builds and local development do not require an artifact.
    return;
  }
}

function indexBlocks(blocks: ManualBlock[]): ManualBlock[] {
  return blocks.flatMap(block => {
    const children = indexBlocks(block.children);
    if (block.type === "image" && block.media.name) {
      return [{ ...block, children, media: { name: block.media.name, caption: [] } }];
    }
    if (block.type === "child_page" || block.type === "child_database" ||
        block.type === "heading_1" || block.type === "heading_2" || block.type === "heading_3") {
      return [{ ...block, children }];
    }
    return children;
  });
}

/** Keep navigation and headings available on cold starts after the body has expired. */
export function indexPage(page: ManualSnapshot["pages"][number]) {
  const anchors = practiceAnchors(page);
  return { ...page, ...(anchors && { practiceAnchors: anchors }), blocks: indexBlocks(page.blocks), plainText: "" };
}

export function manualIndex(snapshot: ManualSnapshot): ManualSnapshot {
  return {
    ...snapshot,
    pages: snapshot.pages.map(indexPage),
  };
}
