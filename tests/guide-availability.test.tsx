import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { guideAvailable } from "@/src/components/guide/availability";
import MonthlyPage from "@/app/(protected)/monthly/page";
import ReflectionPage from "@/app/(protected)/reflection/page";
import RequestPage from "@/app/(protected)/request/page";
import IdeasPage from "@/app/(protected)/ideas/page";
import LatestPage from "@/app/(protected)/latest/page";

afterEach(() => vi.unstubAllEnvs());

describe("投稿・記録機能の表示", () => {
  it("未設定では操作フォームを出さず、指導と検索へのリンクを表示する", async () => {
    vi.stubEnv("GUIDE_ENABLED", undefined);
    const searchParams = Promise.resolve({});
    const pages = [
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

  it("振り返り入力の対象者と注意事項を先に明示する", async () => {
    vi.stubEnv("GUIDE_ENABLED", undefined);
    vi.stubEnv("REPLIT_DEPLOYMENT", undefined);
    const now = vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-11-30T15:00:00Z"));
    try {
      const html = renderToStaticMarkup(await ReflectionPage({ searchParams: Promise.resolve({}) }));
      expect(html).toContain("振り返りを共有");
      expect(html).toContain("現在準備中です");
      expect(html).toContain("<fieldset disabled");
      expect(html).toContain("スタッフ全員に共有されます");
      expect(html).toContain("氏名");
      expect(html).toContain('value="2026-12-01"');
      expect(html).toContain("気づいたこと（必須）");
      expect(html).toContain("うまくいった工夫（任意）");
      for (const course of ["初級", "中級", "上級", "チャレンジ"]) expect(html).toContain(course);
      expect(html).not.toMatch(/投稿|記録する|保存したメニュー例/);
    } finally {
      now.mockRestore();
    }
  });

  it("要望は管理者だけに届ける案内を表示し、全員への共有操作を出さない", () => {
    vi.stubEnv("REPLIT_DEPLOYMENT", undefined);
    const html = renderToStaticMarkup(<RequestPage />);
    expect(html).toContain("現在準備中です");
    expect(html).toContain("<fieldset disabled");
    expect(html).toContain("管理者だけが読みます");
    expect(html).toContain("緊急の場合は、すぐに責任者に連絡してください。");
    expect(html).toContain("要望（必須）");
    expect(html).not.toMatch(/スタッフ全員|共有|forms\.gle/);
  });

  it("本番で専用の接続がある場合だけ入力できる", async () => {
    vi.stubEnv("GUIDE_ENABLED", "false");
    vi.stubEnv("REPLIT_DEPLOYMENT", "1");
    vi.stubEnv("NOTION_TOKEN", "manual-only");
    vi.stubEnv("GUIDE_NOTION_TOKEN", "dedicated");
    for (const page of [<RequestPage key="request" />, await ReflectionPage({ searchParams: Promise.resolve({}) })]) {
      const html = renderToStaticMarkup(page);
      expect(html).not.toMatch(/準備中|disabled|dedicated|manual-only/);
      expect(html).toContain("<form");
    }
  });

  it("閲覧専用ではメニュー例を作成でき、記録やアイデアの操作は表示しない", async () => {
    vi.stubEnv("GUIDE_ENABLED", undefined);
    const page = await MonthlyPage({ searchParams: Promise.resolve({ course: "上級", idea: "ignored" }) });
    const html = renderToStaticMarkup(page);
    expect(html).toContain("閲覧専用");
    expect(html).toContain("メニュー例を作る");
    expect(html).toContain("約300m");
    expect(html).not.toMatch(/クラス名|振り返り|前月|メニュー例を保存|投稿|その他|ignored/);
  });

  it("有効でも必要な設定が欠けていれば操作を出さない", () => {
    vi.stubEnv("GUIDE_ENABLED", "true");
    vi.stubEnv("GUIDE_SIGNING_KEY", undefined);
    expect(guideAvailable()).toBe(false);
  });
});
