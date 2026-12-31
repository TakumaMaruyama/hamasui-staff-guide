import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { guideAvailable } from "@/src/components/guide/availability";
import MonthlyPage from "@/app/(protected)/monthly/page";
import ReflectionPage from "@/app/(protected)/reflection/page";
import IdeasPage from "@/app/(protected)/ideas/page";
import LatestPage from "@/app/(protected)/latest/page";

afterEach(() => vi.unstubAllEnvs());

describe("投稿・記録機能の表示", () => {
  it("未設定では操作フォームを出さず、指導と検索へのリンクを表示する", async () => {
    vi.stubEnv("GUIDE_ENABLED", undefined);
    const searchParams = Promise.resolve({});
    const pages = [
      await MonthlyPage({ searchParams }),
      await ReflectionPage({ searchParams }),
      await IdeasPage({ searchParams }),
      LatestPage(),
    ];
    for (const page of pages) {
      const html = renderToStaticMarkup(page);
      expect(html).toContain("投稿・記録機能は利用できません");
      expect(html).toContain('href="/coaching"');
      expect(html).toContain('href="/search"');
      expect(html).not.toMatch(/<(form|button|input|textarea)\b/);
    }
  });

  it("有効でも必要な設定が欠けていれば操作を出さない", () => {
    vi.stubEnv("GUIDE_ENABLED", "true");
    vi.stubEnv("GUIDE_SIGNING_KEY", undefined);
    expect(guideAvailable()).toBe(false);
  });
});
