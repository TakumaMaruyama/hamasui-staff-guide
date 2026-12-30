import { Feed } from "@/src/components/guide/feed";

export const metadata = { title: "新着" };

export default function LatestPage() {
  return <div className="page-container standard-page">
    <Feed all />
  </div>;
}
