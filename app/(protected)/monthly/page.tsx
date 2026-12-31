import { GuideUnavailable, guideAvailable } from "@/src/components/guide/availability";
import { Monthly } from "@/src/components/guide/monthly";
import { courses } from "@/src/lib/guide/menu";

export const metadata = { title: "メニュー例作成" };
export default async function MonthlyPage({ searchParams }: { searchParams: Promise<{ course?: string; idea?: string }> }) {
  const { course, idea } = await searchParams;
  return <div className="page-container standard-page">
    {guideAvailable() ? <>
      <header className="standard-page__header"><h1>メニュー例作成</h1></header>
      <Monthly idea={typeof idea === "string" ? idea : undefined} course={courses.find(item => item === course) ?? "初級"} />
    </> : <GuideUnavailable title="メニュー例作成" />}
  </div>;
}
