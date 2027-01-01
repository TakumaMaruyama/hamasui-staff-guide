import { guideAvailable } from "@/src/components/guide/availability";
import { Monthly } from "@/src/components/guide/monthly";
import { courses } from "@/src/lib/guide/menu";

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
      recordsEnabled={recordsEnabled}
      idea={recordsEnabled && typeof idea === "string" ? idea : undefined}
      course={courses.find(item => item === course) ?? "初級"}
    />
  </div>;
}
