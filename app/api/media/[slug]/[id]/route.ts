import { staffSession } from "@/src/lib/access/session";
import { findMedia, notionAsset } from "@/src/lib/manuals/media";
import { loadManualSnapshot } from "@/src/lib/manuals/server";
import { getManualRepository } from "@/src/lib/notion";

export const dynamic = "force-dynamic";

const types = {
  image: ["image/jpeg", "image/png", "image/gif", "image/webp", "image/avif", "image/svg+xml"],
  video: ["video/mp4", "video/webm", "video/ogg"],
  pdf: ["application/pdf"],
  file: ["application/pdf", "application/octet-stream", "text/plain", "application/zip",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],
};
const security = {
  "Cache-Control": "private, no-store, max-age=0, must-revalidate",
  "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "Cross-Origin-Resource-Policy": "same-origin",
};
const denied = (status: number) => new Response(null, { status, headers: security });

export async function GET(request: Request, context: { params: Promise<{ slug: string; id: string }> }) {
  try {
    if (!await staffSession(request.headers)) return denied(403);
    const { slug, id } = await context.params;
    const data = await loadManualSnapshot();
    if (!data.ok) return denied(503);
    const page = data.data.snapshot.pages.find(item => item.slug === slug);
    if (!page) return denied(404);
    // Force a current provider read, including ancestors. An initial cached
    // snapshot cannot authorize attachment delivery after deletion or a move.
    const current = await getManualRepository().getPage({ ...data.data, source: "stale", warning: "index" }, page, true);
    const block = current && findMedia(current.blocks, id);
    const url = block?.media.url;
    if (!block || !url || !notionAsset(url)) return denied(404);
    const range = request.headers.get("range");
    const upstream = await fetch(url, {
      cache: "no-store", redirect: "error", signal: AbortSignal.timeout(30000),
      headers: range && block.type === "video" && /^bytes=\d+-\d*$/.test(range) ? { Range: range } : {},
    });
    const type = upstream.headers.get("content-type")?.split(";")[0].toLowerCase() ?? "";
    if (!upstream.ok || !types[block.type].includes(type)) {
      await upstream.body?.cancel();
      return denied(404);
    }
    const headers = new Headers({ ...security, "Content-Type": type });
    if (block.type === "file") headers.set("Content-Disposition", "attachment");
    if (block.type === "video") {
      for (const key of ["accept-ranges", "content-range"]) {
        const value = upstream.headers.get(key);
        if (value) headers.set(key, value);
      }
    }
    return new Response(upstream.body, { headers, status: upstream.status });
  } catch {
    return denied(503);
  }
}
