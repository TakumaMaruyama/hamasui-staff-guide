import { CourseLanes } from "@/src/components/course-lanes";
import { guideAvailable } from "@/src/components/guide/availability";
import Link from "next/link";
import { Feed } from "@/src/components/guide/feed";
import type { Metadata } from "next";
import { Suspense } from "react";
import { ManualLoading } from "@/src/components/manual-loading";
import { ManualPreferenceLists } from "@/src/components/manual-preferences";
import { ManualUnavailable, StaleWarning } from "@/src/components/manual-state";
import { SearchForm } from "@/src/components/search-form";
import { SyncButton } from "@/src/components/sync-button";
import { coachingReferenceAssets } from "@/src/lib/manuals/coaching-reference";
import {
  coachingCourses,
  fieldManualGroups,
  instructionPage,
  type FieldManualGroup,
  type FieldManualGroupKey,
} from "@/src/lib/manuals/field-navigation";
import {
  formatDate,
  recentPages,
} from "@/src/lib/manuals/presentation";
import { loadManualSnapshot } from "@/src/lib/manuals/server";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "ホーム",
};

async function HomeContent() {
  const result = await loadManualSnapshot();
  if (!result.ok) {
    return (
      <div className="page-container page-container--state">
        <ManualUnavailable />
      </div>
    );
  }

  const { snapshot, source, warning } = result.data;
  const enabled = guideAvailable();
  const groups = fieldManualGroups(snapshot);
  const { courses } = coachingCourses(snapshot);
  const coachingReferences = coachingReferenceAssets(snapshot);
  const updates = recentPages(snapshot);
  const root = snapshot.pages.find((page) => page.id === snapshot.rootPageId);
  const pageSummaries = snapshot.pages
    .filter((page) => page.id !== snapshot.rootPageId)
    .map(({ id, title, slug }) => ({ id, title, slug }));
  const normalizeTitle = (value: string) => value.normalize("NFKC").replace(/[\s｜|]/g, "");
  const newcomerPage = snapshot.pages.find((page) => {
    const title = normalizeTitle(page.title);
    return title.includes("新人スタッフ") && title.includes("初日の流れ");
  });
  const guideLink = (title: string, page = snapshot.pages.find(item => item.title.trim() === title)) =>
    page ? `/manual/${encodeURIComponent(page.slug)}` : `/search?q=${encodeURIComponent(title)}`;
  const trainingPage = snapshot.pages.find(page => /研修/.test(page.title));
  const mapPage = instructionPage(snapshot) ?? snapshot.pages.find((page) => {
    const title = normalizeTitle(page.title);
    return /昇級|進級/.test(title) && title.includes("指導内容") && title.includes("マップ");
  }) ?? snapshot.pages.find((page) => page.slug === coachingReferences[1]?.page?.slug);

  return (
    <>
      {source === "stale" || warning === "stale-fallback" ? (
        <StaleWarning syncedAt={snapshot.syncedAt} warning={warning} />
      ) : null}

      <div className="page-container home-content">
        <div className="home-workspace">
          <div className="home-instruction">
            <section className="home-coaching-panel" aria-labelledby="home-coaching-title">
              <div className="section-heading">
                <h2 id="home-coaching-title">指導を探す</h2>
                <Link href="/coaching">コースの全体像</Link>
              </div>
              <div className="home-search"><SearchForm /></div>
              <Link className="concern-entry" href="/concerns">悩みから探す<span aria-hidden="true">→</span></Link>
              <CourseLanes courses={courses} />
            </section>
            <nav className="home-group" aria-labelledby="lesson-title">
              <h2 id="lesson-title">レッスン</h2>
              <Link className="lesson-create" href="/monthly">
                <span aria-hidden="true">📋</span>メニュー例を作る
                <small>1回分・4回分</small><span className="home-arrow" aria-hidden="true" />
              </Link>
              <div className="lesson-guides">
                {["レッスン準備", "片付け"].map((title, i) => (
                  <Link key={title} href={guideLink(title)}>
                    <span aria-hidden="true">{i === 0 ? "🤿" : "🧺"}</span>
                    <span className="home-arrow" aria-hidden="true" />
                    <strong>{title}</strong>
                  </Link>
                ))}
              </div>
              {enabled && <Link href="/reflection">振り返り</Link>}
            </nav>
            <nav className="home-group" aria-labelledby="reference-title">
              <h2 id="reference-title">指導の資料</h2>
              <div className="home-reference">
                <Link href={mapPage ? guideLink("", mapPage) : "/coaching#coaching-map"}>
                  <span aria-hidden="true">🗺️</span>昇級・指導内容マップ<span className="home-arrow" aria-hidden="true" />
                </Link>
                <Link href={guideLink("基本方針")}>
                  <span aria-hidden="true">📘</span>基本方針<span className="home-arrow" aria-hidden="true" />
                </Link>
              </div>
            </nav>
            <nav className="home-group" aria-labelledby="training-title">
              <h2 id="training-title">新人・研修</h2>
              <div className="home-reference home-training">
                <Link href={guideLink("新人スタッフ 初日の流れ", newcomerPage)}>
                  初日の流れ<span className="home-arrow" aria-hidden="true" />
                </Link>
                <Link href={guideLink("研修", trainingPage)}>
                  研修<span className="home-arrow" aria-hidden="true" />
                </Link>
              </div>
            </nav>
          </div>
          <div className="home-sidebar">
            {OPERATION_FIELD_LINKS.some(item => groups.some(group => group.key === item.key && group.pages.length)) && (
              <section className="field-command-panel" aria-labelledby="field-command-title">
                <div className="section-heading">
                  <h2 id="field-command-title">指導以外の業務</h2>
                </div>

                <div className="field-action-grid">
                  {OPERATION_FIELD_LINKS.map((item) => {
                    const group = groups.find((candidate) => candidate.key === item.key);
                    if (!group?.pages.length) return null;
                    return (
                      <Link className="field-action-card" href={item.href} key={item.key}>
                        <span>
                          <strong>{item.label}</strong>
                          <small>{group.pages.length}件</small>
                        </span>
                        <span aria-hidden="true">→</span>
                      </Link>
                    );
                  })}
                </div>
              </section>
            )}
            <ManualPreferenceLists pages={pageSummaries} />
            {enabled && <Feed />}
          </div>
        </div>

        {OPERATION_FIELD_LINKS.map((item) => (
          <FieldManualSection
            group={groups.find((candidate) => candidate.key === item.key)}
            id={`field-${item.key}`}
            key={item.key}
            title={item.label}
          />
        ))}

        <SecondaryManualSection groups={groups} />

        <section className="home-section" aria-labelledby="recent-title">
          <div className="section-heading">
            <div>
              <h2 id="recent-title">最近更新されたページ</h2>
            </div>
          </div>
          {updates.length > 0 ? (
            <ol className="recent-list">
              {updates.map((page) => (
                <li key={page.id}>
                  <Link href={`/manual/${encodeURIComponent(page.slug)}`}>
                    <span>
                      <strong>{page.title}</strong>
                      <small>{page.breadcrumbs.at(-1)?.title ?? root?.title ?? "マニュアル"}</small>
                    </span>
                    <time dateTime={page.lastEditedTime}>{formatDate(page.lastEditedTime)}</time>
                    <span aria-hidden="true">→</span>
                  </Link>
                </li>
              ))}
            </ol>
          ) : (
            <p className="empty-state">更新日は取得できませんでした。</p>
          )}
        </section>

        <section className="all-manuals-panel" aria-labelledby="all-manuals-title">
          <div>
            <p className="eyebrow">全{snapshot.pages.length}ページ</p>
            <h2 id="all-manuals-title">すべてのマニュアル</h2>
          </div>
          <Link href="/manuals">一覧を開く →</Link>
        </section>

        <footer className="sync-footer">
          <div>
            <small>最終同期</small>
            <strong>{formatDate(snapshot.syncedAt, true) ?? "取得できません"}</strong>
          </div>
          <SyncButton />
        </footer>
      </div>
    </>
  );
}

const OPERATION_FIELD_LINKS: Array<{
  key: Extract<FieldManualGroupKey, "before" | "after" | "guardian">;
  label: string;
  href: string;
}> = [
  { key: "before", label: "指導前", href: "#field-before" },
  { key: "after", label: "指導後", href: "#field-after" },
  { key: "guardian", label: "保護者対応", href: "#field-guardian" },
];

function FieldManualSection({ group, id, title }: { group?: FieldManualGroup; id: string; title: string }) {
  if (!group || group.pages.length === 0) return null;
  return (
    <section className="home-section field-manual-section" id={id} aria-labelledby={`${id}-title`}>
      <div className="section-heading">
        <div>
          <h2 id={`${id}-title`}>{title}</h2>
        </div>
      </div>
      <div className="field-page-grid">
        {group.pages.map((page) => (
          <Link href={`/manual/${encodeURIComponent(page.slug)}`} key={page.id}>
            <strong>{page.title}</strong>
            <span aria-hidden="true">→</span>
          </Link>
        ))}
      </div>
    </section>
  );
}

function SecondaryManualSection({ groups }: { groups: FieldManualGroup[] }) {
  const secondaryGroups = groups.filter(
    (group) => (group.key === "intro" || group.key === "other") && group.pages.length > 0,
  );
  if (secondaryGroups.length === 0) return null;
  return (
    <section className="home-section secondary-manuals" aria-labelledby="secondary-manuals-title">
      <div className="section-heading">
        <div>
          <h2 id="secondary-manuals-title">その他のマニュアル</h2>
        </div>
      </div>
      <div className="secondary-manuals__groups">
        {secondaryGroups.map((group, index) => (
          <div className="secondary-manual-group" key={`${group.key}-${group.sourceTitle ?? group.title}-${index}`}>
            <h3>{group.key === "intro" ? group.title : (group.sourceTitle ?? group.title)}</h3>
            <div className="secondary-manuals__links">
              {group.pages.map((page) => (
                <Link href={`/manual/${encodeURIComponent(page.slug)}`} key={page.id}>{page.title}</Link>
              ))}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

export default function HomePage() {
  return (
    <Suspense fallback={<ManualLoading variant="home" />}>
      <HomeContent />
    </Suspense>
  );
}
