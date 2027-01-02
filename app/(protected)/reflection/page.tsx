import { guideAvailable } from "@/src/components/guide/availability";
import { Reflection } from "@/src/components/guide/reflection";
import { SharedReflection } from "@/src/components/guide/shared-reflection";
import { todayJst, classNames } from "@/src/lib/guide/dates";
import { feedbackAvailable } from "@/src/lib/guide/staff-feedback";

export const dynamic = "force-dynamic";
export const metadata = { title: "振り返り" };

export default async function ReflectionPage({ searchParams }: { searchParams: Promise<{ plan?: string; round?: string }> }) {
  const params = await searchParams;
  return <div className="page-container standard-page">
    <header className="standard-page__header"><h1>振り返り</h1></header>
    {guideAvailable() ?
      <Reflection classNames={classNames} initial={typeof params.plan === "string" ? params.plan : ""} round={Number(params.round) || 0} />
      : <SharedReflection today={todayJst()} available={feedbackAvailable()} />}
  </div>;
}
