import type { ManualSnapshot } from "@/src/types/manual";

export type InternalManualLink = {
  slug: string;
  title: string;
};

export type InternalManualLinks = Record<string, InternalManualLink>;

function canonicalNotionPageId(value: string): string | undefined {
  const compact = value.replaceAll("-", "").toLowerCase();
  return /^[0-9a-f]{32}$/.test(compact) ? compact : undefined;
}

/** Only Notion-hosted URLs are inspected for page IDs. */
export function notionPageIdFromHref(href?: string): string | undefined {
  if (!href) return undefined;
  try {
    const url = new URL(href);
    const host = url.hostname.toLowerCase();
    if (host !== "app.notion.com" && host !== "notion.so" && !host.endsWith(".notion.so")
      && host !== "notion.site" && !host.endsWith(".notion.site")) {
      return undefined;
    }
    const queryId = url.searchParams.get("p");
    if (queryId) {
      const pageId = canonicalNotionPageId(queryId);
      if (pageId) return pageId;
    }
    const path = decodeURIComponent(url.pathname);
    const suffix = path.match(/(?:^|[-/])([0-9a-f]{32}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/?$/i)?.[1];
    return suffix ? canonicalNotionPageId(suffix) : undefined;
  } catch {
    return undefined;
  }
}

export function internalManualLinks(snapshot: ManualSnapshot): InternalManualLinks {
  return Object.fromEntries(snapshot.pages.map((page) => [
    page.id.replaceAll("-", "").toLowerCase(),
    { slug: page.slug, title: page.title },
  ]));
}
