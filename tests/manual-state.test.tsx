import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ManualLoading } from "@/src/components/manual-loading";
import { ManualNotice } from "@/src/components/manual-state";

describe("記事の読み込み案内", () => {
  it.each([undefined, "initial", "index", "refreshing", "refresh-cooldown"] as const)(
    "通常時・同期中（%s）は読み込み時間の案内だけを出す", warning => {
      const html = renderToStaticMarkup(<ManualNotice warning={warning} />);
      expect(html).toContain("Notion");
      expect(html).not.toMatch(/最終同期|前回取得|タイトル・見出し|確認できませんでした|読み込み中/);
    },
  );

  it("取得失敗時も時間の案内を残し、時刻なしで失敗を示す", () => {
    const html = renderToStaticMarkup(<ManualNotice warning="stale-fallback" />);
    expect(html).toContain("Notion");
    expect(html).toContain("最新の内容を確認できませんでした");
    expect(html).not.toMatch(/最終同期|前回取得|タイトル・見出し/);
  });

  it("待機中の状態だけを読み上げる", () => {
    const html = renderToStaticMarkup(<ManualLoading />);
    expect(html).toContain('role="status"');
    expect(html).toContain("読み込み中…");
  });
});
