import Link from "next/link";
import { guideService } from "@/src/lib/guide/config";
import { Unavailable } from "@/src/lib/guide/records";

// Use the same server-side configuration check as the API without contacting Notion.
export function guideAvailable() {
  try {
    guideService();
    return true;
  } catch (error) {
    if (error instanceof Unavailable) return false;
    throw error;
  }
}

export function GuideUnavailable({ title }: { title: string }) {
  return (
    <section className="guide-unavailable" aria-labelledby="guide-unavailable-title">
      <h1 id="guide-unavailable-title">{title}</h1>
      <p>現在、投稿・記録機能は利用できません。指導内容や業務手順はマニュアルで確認できます。</p>
      <Link href="/coaching">指導を探す</Link>
      <Link href="/search">マニュアルを検索</Link>
    </section>
  );
}
