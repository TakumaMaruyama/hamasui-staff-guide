import { GuideUnavailable, guideAvailable } from "@/src/components/guide/availability";
import { Feed } from "@/src/components/guide/feed";
export const metadata = { title: "そのアイデア、いただきます！" };

export default async function IdeasPage({ searchParams }: { searchParams: Promise<{ topic?: string }> }) {
  const params = await searchParams;
  return <div className="page-container standard-page">
    {guideAvailable() ? <Feed ideas topic={typeof params.topic === "string" ? params.topic : undefined} /> : <GuideUnavailable title="そのアイデア、いただきます！" />}
  </div>;
}
