import { sharedPractices, articlePracticeCount } from "@/src/lib/guide/practice-methods";
import { CourseLanes } from "@/src/components/course-lanes";
import { guideAvailable } from "@/src/components/guide/availability";
import { ManualLink as Link } from "@/src/components/manual-link";
import { LessonLinks } from "@/src/components/guide/feed";
import type { Metadata } from "next";
import { setTimeout as delay } from "node:timers/promises";
import { ImageLightbox } from "@/src/components/image-lightbox";
import { ManualUnavailable, ManualNotice } from "@/src/components/manual-state";
import { coachingReferenceAssets, type CoachingReferenceAsset } from "@/src/lib/manuals/coaching-reference";
import {
  coachingCourseKeyFromParam,
  coachingCourses,
  instructionPage,
  type CoachingCourse,
} from "@/src/lib/manuals/field-navigation";
import { loadCurrentPage, loadManualSnapshot } from "@/src/lib/manuals/server";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "指導を探す" };

const COURSE_REFERENCE_BY_KEY = {
  beginner: "hs-v4-intro.svg",
  intermediate: "hs-v4-middle.svg",
  advanced: "hs-v4-upper.svg",
  challenge: "hs-v4-team.svg",
} as const;

type CoachingPageProps = {
  searchParams: Promise<{ course?: string | string[] }>;
};

export default async function CoachingPage({ searchParams }: CoachingPageProps) {
  const result = await loadManualSnapshot();
  if (!result.ok) {
    return (
      <div className="page-container page-container--state">
        <ManualUnavailable />
      </div>
    );
  }

  const { snapshot, source, warning } = result.data;
  const { courses, hints } = coachingCourses(snapshot);
  let references = coachingReferenceAssets(snapshot);
  const instruction = instructionPage(snapshot);
  const params = await searchParams;
  const selectedKey = coachingCourseKeyFromParam(params.course);
  const selectedCourse = courses.find((course) => course.key === selectedKey);

  if (source === "stale") {
    const requested = selectedCourse
      ? references.filter(asset => asset.name === COURSE_REFERENCE_BY_KEY[selectedCourse.key])
      : references.slice(0, 2);
    const owners = new Set(requested.map(asset => asset.page?.slug).filter(Boolean));
    const pages = snapshot.pages.filter(page => owners.has(page.slug));
    if (pages.length) {
      // An image owner can be the root of the manual. Keep the course links
      // available while a slow media request continues in the background.
      const loading = Promise.all(pages.map(page => loadCurrentPage(result.data, page)));
      const current = await Promise.race([
        loading,
        delay(1_000, undefined, { ref: false }),
      ]);
      if (current) {
        const refreshed = current.flatMap(item => item.ok && item.page ? [item.page] : []);
        references = coachingReferenceAssets({ ...snapshot, pages: refreshed });
      }
    }
  }

  return (
    <>
      <div className="page-container standard-page coaching-page">
        <header className="standard-page__header">
          <h1>指導を探す</h1>
          <Link className="coaching-search" href="/search">
            <span className="guide-icon guide-icon--search" aria-hidden="true" />子どもの様子から探す
          </Link>
          <p className={selectedCourse ? "sr-only" : undefined}>{selectedCourse
            ? `${selectedCourse.title}コースの種目から、確認したい指導を選んでください。`
            : "担当するコースを選ぶと、必要な種目だけを確認できます。"}</p>
        </header>

        <ManualNotice warning={warning} />
        <details className="coaching-reference" id="coaching-map">
          <summary>指導の全体像を見る</summary>
          <p>昇級はすべての基準を満たし、本人に次の級へ進みたい気持ちがあることが条件です。</p>
          {instruction && <Link href={`/manual/${encodeURIComponent(instruction.slug)}`}>指導内容と昇級基準を見る</Link>}
          <div className="coaching-overview__images">
            {references.slice(0, 2).map((asset) => <CoachingReferenceImage key={asset.name} asset={asset} rootSlug={snapshot.pages.find((page) => page.id === snapshot.rootPageId)?.slug} />)}
          </div>
        </details>

        <CourseLanes courses={courses} selected={selectedCourse?.key} />

        {selectedCourse ? (
          <SelectedCourse
            course={selectedCourse}
            shared={sharedPractices(courses, selectedCourse)}
            separate={selectedCourse.key === "challenge" ? [] : snapshot.pages.filter(page =>
              page.title === "自由泳ぎ" || (selectedCourse.key === "advanced" && page.title === "十二泳法"))}
            reference={references.find((asset) => asset.name === COURSE_REFERENCE_BY_KEY[selectedCourse.key])}
            rootSlug={snapshot.pages.find((page) => page.id === snapshot.rootPageId)?.slug}
          />
        ) : null}

        {guideAvailable() && <LessonLinks />}
        <section className="home-section coaching-hints" aria-labelledby="coaching-hints-title">
          <div className="section-heading">
            <h2 id="coaching-hints-title">指導のヒント</h2>
          </div>
          {hints.length > 0 ? (
            <div className="field-page-grid">
              {hints.map((page) => (
                <Link href={`/manual/${encodeURIComponent(page.slug)}`} key={page.id}>
                  <strong>{page.title}</strong>
                  <span aria-hidden="true">→</span>
                </Link>
              ))}
            </div>
          ) : (
            <p className="empty-state">該当するマニュアルはありません。</p>
          )}
        </section>
      </div>
    </>
  );
}

function SelectedCourse({
  course,
  shared,
  separate,
  reference,
  rootSlug,
}: {
  course: CoachingCourse;
  shared: CoachingCourse["pages"];
  separate: CoachingCourse["pages"];
  reference?: CoachingReferenceAsset;
  rootSlug?: string;
}) {
  return (
    <section
      className="coaching-course coaching-course--selected"
      aria-labelledby="selected-course-title"
    >
      <header className="coaching-course__header">
        <h2 id="selected-course-title">{course.title}コース</h2>
        {course.page ? (
          <Link href={`/manual/${encodeURIComponent(course.page.slug)}`}>
            コース概要
          </Link>
        ) : null}
      </header>

      <div className="coaching-course__poster">
        {reference ? (
          <CoachingReferenceImage asset={reference} rootSlug={rootSlug} />
        ) : (
          <p className="manual-image-fallback" role="status">Notionのコース資料を確認できません。コース概要や種目リンクから本文を確認してください。</p>
        )}
      </div>

      <div className="coaching-skills">
        <div className="coaching-step-heading">
          <h3>確認する種目を選ぶ</h3>
        </div>

        {course.pages.length > 0 ? (
          <PracticeLinks pages={course.pages.filter(page => !separate.includes(page))} showCount={course.key !== "challenge"} />
        ) : (
          <p className="empty-state">該当するマニュアルはありません。</p>
        )}
        {shared.length > 0 && <>
          <h3>共通の練習</h3>
          <PracticeLinks pages={shared} showCount />
        </>}
        {separate.length > 0 && <>
          <h3>その他の練習</h3>
          <PracticeLinks pages={separate} showCount={false} />
        </>}
      </div>
    </section>
  );
}

function CoachingReferenceImage({
  asset,
  rootSlug,
}: {
  asset: CoachingReferenceAsset;
  rootSlug?: string;
}) {
  const src = safeImageUrl(asset.src);
  const sourceSlug = asset.page?.slug ?? rootSlug;
  const fallbackHref = sourceSlug ? `/manual/${encodeURIComponent(sourceSlug)}` : "/manuals";
  if (!src) {
    return (
      <figure className="manual-image-fallback" role="status">
        <p>Notionに登録された画像を表示できません。資料の説明と関連ページを確認してください。</p>
        {asset.caption ? <figcaption>{asset.caption}</figcaption> : <figcaption>{asset.alt}</figcaption>}
        <Link href={fallbackHref}>{asset.page?.title ?? "マニュアル一覧"}を開く</Link>
      </figure>
    );
  }
  return (
    <ImageLightbox
      key={`${asset.name}-${src}`}
      src={src}
      alt={asset.alt}
      caption={asset.caption}
      fallbackHref={fallbackHref}
      fallbackLinkLabel={`${asset.page?.title ?? "マニュアル"}の本文を確認する`}
    />
  );
}

function safeImageUrl(value?: string): string | undefined {
  if (!value) return undefined;
  if (value.startsWith("/api/media/")) return value;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:" ? value : undefined;
  } catch {
    return undefined;
  }
}

function PracticeLinks({ pages, showCount }: { pages: CoachingCourse["pages"]; showCount: boolean }) {
  return <div className="coaching-skill-grid">
    {pages.map(page => {
      const count = showCount ? articlePracticeCount(page) : 0;
      return <Link href={`/manual/${encodeURIComponent(page.slug)}`} key={page.id}>
        <strong>{page.title}</strong>
        {count > 0 && <small>練習例{count}通り</small>}
        <span aria-hidden="true">→</span>
      </Link>;
    })}
  </div>;
}
