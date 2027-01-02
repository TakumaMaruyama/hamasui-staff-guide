import { guideAvailable } from "@/src/components/guide/availability";
import { Monthly } from "@/src/components/guide/monthly";
import { classNames } from "@/src/lib/guide/dates";
import { courses, defaults, focusOptions, situationOptions, distance, practiceSafety } from "@/src/lib/guide/menu";

const situationalHints = [
  { label: "泳力に差がある", hint: "一人ずつ、どこまで同じ動きで進めるかを見て、練習の長さを調整します。", query: "指導ネタ" },
  { label: "水が怖い", hint: "水に近づくと顔を引くか、本人が何を怖がっているかを確認します。", query: "顔つけが怖い" },
  { label: "後半に疲れる", hint: "どこから泳ぎが崩れるかを見て、短い区間で様子を確認します。", query: "途中で疲れる" },
];

export const metadata = { title: "メニュー例作成" };
export default async function MonthlyPage({ searchParams }: { searchParams: Promise<{ course?: string; idea?: string }> }) {
  const { course, idea } = await searchParams;
  const recordsEnabled = guideAvailable();
  return <div className="page-container standard-page">
    <header className="standard-page__header">
      <h1>メニュー例作成</h1>
      {!recordsEnabled && <p>閲覧専用です。作成したメニュー例は保存されません。</p>}
    </header>
    <Monthly
      optionsData={{
        classNames, focusOptions, situationOptions, distance, situationalHints,
        defaults: { 初級: defaults("初級"), 中級: defaults("中級"), 上級: defaults("上級") },
        safety: { クジラ: practiceSafety("クジラ"), 潜水: practiceSafety("潜水") },
      }}
      recordsEnabled={recordsEnabled}
      idea={recordsEnabled && typeof idea === "string" ? idea : undefined}
      course={courses.find(item => item === course) ?? "初級"}
    />
  </div>;
}
