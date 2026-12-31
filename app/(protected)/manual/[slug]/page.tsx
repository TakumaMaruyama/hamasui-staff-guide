import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { ManualArticle } from "@/src/components/manual-article";
import { ManualUnavailable, StaleWarning } from "@/src/components/manual-state";
import { pageBySlug, pageNavigation } from "@/src/lib/manuals/presentation";
import { internalManualLinks } from "@/src/lib/manuals/notion-page-links";
import { loadCurrentPage, loadManualSnapshot } from "@/src/lib/manuals/server";

export const dynamic = "force-dynamic";

type ManualPageProps = { params: Promise<{ slug: string }> };

const loadManualPage = cache(async (slug: string) => {
  const loaded = await loadManualSnapshot();
  if (!loaded.ok) return { ok: false as const };
  const { snapshot } = loaded.data;
  const indexed = pageBySlug(snapshot, slug);
  if (!indexed) return { ok: true as const, page: undefined };
  const current = await loadCurrentPage(loaded.data, indexed);
  if (!current.ok) return current;
  const page = current.page;
  return {
    ok: true as const,
    page,
    pageLinks: internalManualLinks(snapshot),
    fallback: current.fallback,
    navigation: page ? pageNavigation(snapshot, page) : undefined,
    syncedAt: snapshot.syncedAt,
  };
});

export async function generateMetadata({ params }: ManualPageProps): Promise<Metadata> {
  const { slug } = await params;
  const loaded = await loadManualPage(slug);
  return {
    title: loaded.ok && loaded.page ? loaded.page.title : "マニュアル",
  };
}

export default async function ManualPage({ params }: ManualPageProps) {
  const { slug } = await params;
  const loaded = await loadManualPage(slug);
  if (!loaded.ok) return <div className="page-container page-container--state"><ManualUnavailable /></div>;
  if (!loaded.page || !loaded.navigation) notFound();
  return (
    <>
      {loaded.fallback ? <StaleWarning syncedAt={loaded.syncedAt} /> : null}
      <ManualArticle
        page={loaded.page}
        pageLinks={loaded.pageLinks}
        previous={loaded.navigation.previous}
        next={loaded.navigation.next}
      />
    </>
  );
}
