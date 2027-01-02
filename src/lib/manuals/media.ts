import type { ManualBlock, ManualMediaBlock } from "@/src/types/manual";

// The URL of a managed attachment must never enter the browser or a request log.
export function mediaHref(block: ManualMediaBlock, slug?: string) {
  const url = block.media.url;
  if (!url) return;
  try {
    if (block.media.external && !notionAsset(url)) {
      return ["http:", "https:"].includes(new URL(url).protocol) ? url : undefined;
    }
  } catch {
    return;
  }
  if (!slug) return;
  return "/api/media/" + encodeURIComponent(slug) + "/" + encodeURIComponent(block.id);
}

export function findMedia(blocks: ManualBlock[], id: string): ManualMediaBlock | undefined {
  for (const block of blocks) {
    if ("media" in block && block.id === id) return block;
    const nested = findMedia(block.children, id);
    if (nested) return nested;
  }
}

const hosts = new Set([
  "prod-files-secure.s3.us-west-2.amazonaws.com",
  "secure.notion-static.com",
  "file.notion.so",
  "files.notion.so",
  "file.notionusercontent.com",
]);

export function notionAsset(url: string) {
  const parsed = new URL(url);
  return parsed.protocol === "https:" && !parsed.username && !parsed.password && !parsed.port
    && hosts.has(parsed.hostname);
}
