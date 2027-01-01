import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache, Suspense } from "react";
import { ManualLoading } from "@/src/components/manual-loading";
import { ManualArticle } from "@/src/components/manual-article";
import { ManualUnavailable, UpdateFailure } from "@/src/components/manual-state";
import { pageBySlug, pageNavigation } from "@/src/lib/manuals/presentation";
import { internalManualLinks } from "@/src/lib/manuals/notion-page-links";
import { loadCurrentPage, loadManualSnapshot } from "@/src/lib/manuals/server";

export const dynamic = "force-dynamic";

type ManualPageProps = { params: Promise<{ slug: string }> };

const loadManualIndex = cache(async (slug: string) => {
  const loaded = await loadManualSnapshot();
  if (!loaded.ok) return { ok: false as const };
  const { snapshot } = loaded.data;
  const indexed = pageBySlug(snapshot, slug);
  return { ok: true as const, page: indexed, data: loaded.data };
});

const loadManualPage = cache(async (slug: string) => {
  const indexed = await loadManualIndex(slug);
  if (!indexed.ok || !indexed.page) return indexed;
  const { snapshot } = indexed.data;
  const current = await loadCurrentPage(indexed.data, indexed.page);
  if (!current.ok) return current;
  const page = current.page;
  return {
    ok: true as const,
    page,
    pageLinks: internalManualLinks(snapshot),
    fallback: current.fallback,
    navigation: page ? pageNavigation(snapshot, page) : undefined,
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
  const indexed = await loadManualIndex(slug);
  if (!indexed.ok) return <div className="page-container page-container--state"><ManualUnavailable /></div>;
  if (!indexed.page) notFound();
  return <Suspense fallback={<ManualLoading />}><ArticleContent slug={slug} /></Suspense>;
}

async function ArticleContent({ slug }: { slug: string }) {
  const loaded = await loadManualPage(slug);
  if (!loaded.ok) return <div className="page-container page-container--state"><ManualUnavailable /></div>;
  if (!loaded.page || !("navigation" in loaded) || !loaded.navigation) notFound();
  return (
    <>
      {loaded.fallback ? <UpdateFailure /> : null}
      <ManualArticle
        page={loaded.page}
        pageLinks={loaded.pageLinks}
        previous={loaded.navigation.previous}
        next={loaded.navigation.next}
      />
    </>
  );
}
