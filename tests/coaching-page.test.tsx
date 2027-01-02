import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { ManualPage, ManualSnapshot } from "../src/types/manual";

const page = (id: string, title: string, parentId?: string): ManualPage => ({
  id,
  title,
  slug: id,
  ...(parentId ? { parentId } : {}),
  breadcrumbs: [],
  plainText: "",
  headings: [],
  blocks: [],
});

const pages = [
  page("beginner", "初級", "root"),
  page("face", "顔つけ", "beginner"),
  page("intermediate", "中級", "root"),
  page("advanced", "上級", "root"),
  page("challenge", "チャレンジ", "root"),
  page("hint", "コース共通の声かけ", "root"),
];

const snapshot: ManualSnapshot = {
  rootPageId: "root",
  syncedAt: "2026-08-30T00:00:00Z",
  pages: [
    {
      ...page("root", "スタッフガイド"),
      blocks: [{
        id: "coaching-database",
        type: "child_database",
        title: "B業務DB",
        isLoaded: true,
        children: pages.map((item) => ({
          id: `link-${item.id}`,
          type: "child_page" as const,
          title: item.title,
          pageId: item.id,
          slug: item.slug,
          children: [],
        })),
      }, ...[
        ["hs-v4-policy.svg", "指導の考え方"],
        ["hs-v4-map.svg", "昇級の見取り図"],
        ["hs-v4-intro.svg", "初級の説明"],
        ["hs-v4-middle.svg", "中級の説明"],
        ["hs-v4-upper.svg", "上級の説明"],
        ["hs-v4-team.svg", "チャレンジの説明"],
      ].map(([name, caption], index) => ({
        id: `reference-${index}`,
        type: "image" as const,
        media: {
          name,
          external: true, url: `https://assets.example.test/${name}`,
          caption: [{ text: caption, style: { bold: false, italic: false, underline: false, strikethrough: false, code: false, color: "default" } }],
        },
        children: [],
      }))],
    },
    ...pages,
  ],
};

vi.mock("@/src/lib/manuals/server", () => ({
  loadManualSnapshot: vi.fn(async () => ({
    ok: true,
    data: { snapshot, source: "live" },
  })),
}));

describe("指導を探す画面", () => {
  it("未選択では4コースとNotionから取得した全体資料だけを表示する", async () => {
    const { default: CoachingPage } = await import("../app/(protected)/coaching/page");
    const html = renderToStaticMarkup(await CoachingPage({ searchParams: Promise.resolve({}) }));
    const imageSources = Array.from(html.matchAll(/<img[^>]+src="([^"]+)"/g), (match) => match[1]);

    expect(imageSources).toEqual([
      "https://assets.example.test/hs-v4-policy.svg",
      "https://assets.example.test/hs-v4-map.svg",
    ]);
    expect(html).toContain("担当するコースを選ぶと");
    expect(html).not.toContain("coaching-prompt");
    expect(html).toContain("指導のヒント");
    expect(html).toContain("昇級の見取り図");
    expect(html).toContain("course=beginner");
    expect(html).toContain("course=challenge");
    expect(html).not.toContain("顔つけ");
    expect(html.indexOf("指導の全体像を見る")).toBeLessThan(html.indexOf('aria-label="コースを選ぶ"'));
  });

  it("記録機能が未設定でも指導のヒントを開ける", async () => {
    vi.stubEnv("GUIDE_ENABLED", undefined);
    try {
      const { default: CoachingPage } = await import("../app/(protected)/coaching/page");
      const html = renderToStaticMarkup(await CoachingPage({ searchParams: Promise.resolve({}) }));
      expect(html).toContain("コース共通の声かけ");
      expect(html).toContain('href="/manual/hint"');
      expect(html).not.toContain('href="/monthly"');
      expect(html).not.toContain('href="/reflection"');
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("選択したコースのNotion資料と種目だけを表示する", async () => {
    const { default: CoachingPage } = await import("../app/(protected)/coaching/page");
    const html = renderToStaticMarkup(await CoachingPage({
      searchParams: Promise.resolve({ course: "beginner" }),
    }));
    const imageSources = Array.from(html.matchAll(/<img[^>]+src="([^"]+)"/g), (match) => match[1]);

    expect(imageSources).toEqual([
      "https://assets.example.test/hs-v4-policy.svg",
      "https://assets.example.test/hs-v4-map.svg",
      "https://assets.example.test/hs-v4-intro.svg",
    ]);
    expect(html).toContain("初級コースの種目から");
    expect(html).toContain("顔つけ");
    expect(html).not.toContain("hs-v4-middle.svg");
    expect(html.indexOf("coaching-course__poster")).toBeLessThan(html.indexOf("確認する種目を選ぶ"));
    expect(html).not.toContain('<details class="coaching-course__poster">');
  });

  it("Notion添付画像は認証済みの配信経路だけを表示する", async () => {
    const { default: CoachingPage } = await import("../app/(protected)/coaching/page");
    const { loadManualSnapshot } = await import("@/src/lib/manuals/server");
    const managed = structuredClone(snapshot);
    for (const block of managed.pages[0].blocks) {
      if (block.type !== "image") continue;
      block.media.external = false;
      block.media.url = "https://file.notion.so/" + block.media.name + "?secret=fixture";
    }
    vi.mocked(loadManualSnapshot).mockResolvedValueOnce({ ok: true, data: { snapshot: managed, source: "fresh" } });
    const html = renderToStaticMarkup(await CoachingPage({ searchParams: Promise.resolve({ course: "beginner" }) }));
    expect(html).toContain('src="/api/media/root/reference-0"');
    expect(html).toContain('src="/api/media/root/reference-2"');
    expect(html).not.toContain("file.notion.so");
    expect(html).not.toContain("secret=fixture");
  });

  it("不正なコース指定は未選択として扱う", async () => {
    const { default: CoachingPage } = await import("../app/(protected)/coaching/page");
    const html = renderToStaticMarkup(await CoachingPage({
      searchParams: Promise.resolve({ course: "unknown" }),
    }));

    expect(html).toContain("担当するコースを選ぶと");
    expect(html).not.toContain("選択中のコース");
  });
});
