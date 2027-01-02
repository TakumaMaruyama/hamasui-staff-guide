import { guideAvailable } from "@/src/components/guide/availability";
import { ManualLink as Link } from "@/src/components/manual-link";
import type { Metadata } from "next";
import { ManualUnavailable, ManualNotice } from "@/src/components/manual-state";
import { SearchForm } from "@/src/components/search-form";
import { SearchScrollRestoration } from "@/src/components/manual-anchor-behavior";
import { SearchResultLink } from "@/src/components/search-result-link";
import { loadManualSnapshot } from "@/src/lib/manuals/server";
import { consultation, safePassage, emergencySearch, emergencyWords, officialSearch, restrictedPractice, searchTerms } from "@/src/lib/guide/search";
import { Feed } from "@/src/components/guide/feed";
import { Answers } from "@/src/components/guide/answers";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "マニュアル検索",
};

type SearchPageProps = {
  searchParams: Promise<{ q?: string | string[] }>;
};

export default async function SearchPage({ searchParams }: SearchPageProps) {
  const params = await searchParams;
  const rawQuery = Array.isArray(params.q) ? params.q[0] : params.q;
  const query = (rawQuery ?? "").slice(0, 120);
  const loaded = await loadManualSnapshot();
  if (!loaded.ok) return <div className="page-container page-container--state"><ManualUnavailable /></div>;
  const { snapshot, source, warning } = loaded.data;
  const results = query.trim() ? officialSearch(snapshot, query) : [];
  const indexOnly = warning === "index";
  const safety = query.trim() && emergencySearch(query, snapshot);
  const emergency = safety && (!restrictedPractice.test(query) || emergencyWords.test(query.normalize("NFKC")));

  return (
    <div className="page-container standard-page search-page">
      <SearchScrollRestoration query={query} />
      <header className="standard-page__header">
        <h1>マニュアルを探す</h1>
      </header>
      <ManualNotice warning={warning} />
      <SearchForm defaultValue={query} />

      {query.trim() && !safety && searchTerms(query).length > 1 && <div className="guide-actions">
        <span>言い換え候補</span>
        {searchTerms(query).slice(1).map(term => <Link key={term} href={"/search?q=" + encodeURIComponent(term)}>{term}</Link>)}
      </div>}
      {emergency && <div className="guide-panel search-emergency">
        <Link href="/emergency">安全・緊急対応の公式手順を見る</Link>
      </div>}
      {query.trim() ? (
        <section className="search-results" aria-labelledby="results-title">
          <div className="section-heading">
            <div>
              <h2 id="results-title">公式マニュアル {results.length}件</h2>
            </div>
          </div>
          {results.length > 0 ? (
            <ol>
              {results.map((result) => (
                <li key={result.page.id}>
                  <SearchResultLink
                    href={`/manual/${encodeURIComponent(result.page.slug)}${result.targetAnchorId ? `#${result.targetAnchorId}` : ""}`}
                  >
                    <span className="search-result__meta">
                      {result.page.breadcrumbs.map((crumb) => crumb.title).join(" / ") || "マニュアル"}
                    </span>
                    <strong>{result.page.title}</strong>
                    {(!indexOnly || result.matchedIn === "heading") && <p>
                      {result.excerptParts.map((part, index) =>
                        part.highlighted ? <mark key={index}>{part.text}</mark> : part.text,
                      )}
                    </p>}
                  </SearchResultLink>
                </li>
              ))}
            </ol>
          ) : (
            <div className="empty-state empty-state--large">
              <strong>該当するマニュアルは見つかりませんでした。</strong>
              <p>言葉を短くするか、別のキーワードでお試しください。</p>
            </div>
          )}
        </section>
      ) : (
        <div className="search-suggestions">
          <p>例えば、次のような言葉で探せます。</p>
          <div>
            {["息継ぎで前の手が沈む", "仰向けが怖い", "初日・研修", "昇級基準", "緊急時対応"].map((term) => (
              <Link key={term} href={`/search?q=${encodeURIComponent(term)}`}>{term}</Link>
            ))}
          </div>
        </div>
      )}
      {safety && !emergency && <p className="guide-notice">実施の条件と安全上の注意を公式マニュアルで確認してください。</p>}
      {query.trim() && !safety && source !== "stale" && guideAvailable() && <>
        <Feed query={query} terms={searchTerms(query)} />
        {safePassage(query) && <Answers query={query} key={query} autoAsk={consultation(query)} />}
      </>}
    </div>
  );
}
