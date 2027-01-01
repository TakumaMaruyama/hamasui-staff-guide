import Link from "next/link";
import type { CachedManualSnapshot } from "@/src/lib/notion/cache";
import { RetryButton } from "./retry-button";

export function ManualUnavailable() {
  return (
    <div className="state-panel" role="alert">
      <span aria-hidden="true">!</span>
      <div>
        <h1>マニュアルを取得できませんでした。</h1>
        <p>時間を置いて、もう一度お試しください。</p>
        <div className="state-panel__actions">
          <RetryButton />
          <Link href="/">ホームに戻る</Link>
        </div>
      </div>
    </div>
  );
}

export function ManualNotice({ warning }: { warning?: CachedManualSnapshot["warning"] }) {
  return (
    <div className="manual-notice">
      <p>記事は外部のNotionから読み込むため、タップ後の表示に時間がかかることがあります。</p>
      {warning === "stale-fallback" && <UpdateFailure />}
    </div>
  );
}

export function UpdateFailure() {
  return <p className="stale-warning" role="status">最新の内容を確認できませんでした。</p>;
}
