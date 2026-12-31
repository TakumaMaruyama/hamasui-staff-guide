import { GuideUnavailable, guideAvailable } from "@/src/components/guide/availability";
import { Reflection } from "@/src/components/guide/reflection";
export const metadata = { title: "振り返り" };

export default async function ReflectionPage({ searchParams }: { searchParams: Promise<{ plan?: string; round?: string }> }) {
  const params = await searchParams;
  return <div className="page-container standard-page">
    {guideAvailable() ? <>
      <header className="standard-page__header"><h1>振り返り</h1></header>
      <Reflection initial={typeof params.plan === "string" ? params.plan : ""} round={Number(params.round) || 0} />
    </> : <GuideUnavailable title="振り返り" />}
  </div>;
}
