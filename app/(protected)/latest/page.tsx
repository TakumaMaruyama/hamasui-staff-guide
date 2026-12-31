import { GuideUnavailable, guideAvailable } from "@/src/components/guide/availability";
import { Feed } from "@/src/components/guide/feed";

export const dynamic = "force-dynamic";
export const metadata = { title: "新着" };

export default function LatestPage() {
  return <div className="page-container standard-page">
    {guideAvailable() ? <Feed all /> : <GuideUnavailable title="新着" />}
  </div>;
}
