import { Monthly } from "@/src/components/guide/monthly";
import { courses } from "@/src/lib/guide/menu";

export const metadata = { title: "月間メニュー" };
export default async function MonthlyPage({ searchParams }: { searchParams: Promise<{ course?: string; idea?: string }> }) {
  const { course, idea } = await searchParams;
  return <div className="page-container standard-page">
    <header className="standard-page__header"><h1>月間メニュー</h1></header>
    <Monthly idea={typeof idea === "string" ? idea : undefined} course={courses.find(item => item === course) ?? "初級"} />
  </div>;
}
