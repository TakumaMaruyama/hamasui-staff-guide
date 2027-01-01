import { ManualNotice } from "@/src/components/manual-state";
import { ConcernFinder } from "@/src/components/guide/concern-finder";
import { concernsFrom, concernSources } from "@/src/lib/guide/concerns";
import { loadCurrentPage, loadManualSnapshot } from "@/src/lib/manuals/server";
import { getManualRepository, type CachedManualSnapshot } from "@/src/lib/notion";

export const dynamic = "force-dynamic";
export const metadata = { title: "悩みから探す" };

async function loadConcerns(data: CachedManualSnapshot) {
  const { snapshot } = data;
  if (data.source !== "stale") return concernsFrom(snapshot);

  // The startup index can outlive the original text. Fetch the four current
  // pages independently and resolve links only against the authorized index.
  const sources = concernSources(snapshot);
  const current = await Promise.all(sources.map(async ({ source }) => {
    const result = await loadCurrentPage(data, source, true);
    return result.ok && result.page?.title === source.title && !result.fallback ? result.page : undefined;
  }));
  const pages = snapshot.pages.filter(page => !sources.some(({ source }) => page.id === source.id));
  const entries = concernsFrom({ ...snapshot, pages: [...pages, ...current.filter(page => page !== undefined)] });
  const hrefs = new Set(entries.flatMap(item => item.links.map(link => link.href.split("#")[0])));
  const targets = pages.filter(page => hrefs.has("/manual/" + encodeURIComponent(page.slug)));
  try {
    await getManualRepository().checkAccess(targets, snapshot, true);
    return entries;
  } catch {
    // A revoked or moved reference must never expose its answer.
    return [];
  }
}

export default async function ConcernsPage() {
  const result = await loadManualSnapshot();
  const entries = result.ok ? await loadConcerns(result.data) : [];
  return (
    <div className="page-container standard-page concern-page">
      <header className="standard-page__header"><h1>悩みから探す</h1></header>
      <ManualNotice warning={result.ok ? result.data.warning : undefined} />
      <ConcernFinder entries={entries} />
    </div>
  );
}
