import { describe, expect, it } from "vitest";
import { highlightSearchText, normalizeSearchText, searchManual } from "../src/lib/search/manual-search";
import type { ManualSnapshot } from "../src/types/manual";

const snapshot: ManualSnapshot = {
  rootPageId: "root",
  syncedAt: "2026-01-01T00:00:00.000Z",
  pages: [
    { id: "title", title: "安全管理", slug: "safety", breadcrumbs: [], plainText: "プールのルール", headings: [], blocks: [] },
    { id: "heading", title: "コース", slug: "course", breadcrumbs: [], plainText: "本文", headings: [{ id: "h", text: "安全 の基準", level: 2 }], blocks: [] },
    { id: "body", title: "業務", slug: "work", breadcrumbs: [], plainText: "入水前に安全確認をします", headings: [], blocks: [] },
  ],
};

describe("manual search", () => {
  it("normalizes NFKC Japanese queries and ranks title, heading, then body", () => {
    expect(normalizeSearchText("  ＡＢＣ　安全  ")).toBe("abc 安全");
    expect(searchManual(snapshot, "安全").map((result) => result.matchedIn)).toEqual(["title", "heading", "body"]);
    expect(searchManual(snapshot, "安全")[1]?.targetAnchorId).toBe("block-h");
  });

  it("targets a heading only when every term matches that same heading", () => {
    const splitHeadings: ManualSnapshot = {
      ...snapshot,
      pages: [{
        ...snapshot.pages[1],
        headings: [
          { id: "first", text: "入水", level: 2 },
          { id: "second", text: "安全確認", level: 2 },
        ],
        plainText: "入水前の安全確認",
      }],
    };

    expect(searchManual(splitHeadings, "入水 安全")[0]).toMatchObject({
      matchedIn: "heading",
    });
    expect(searchManual(splitHeadings, "入水 安全")[0]?.targetAnchorId).toBeUndefined();
    expect(searchManual(splitHeadings, "安全確認")[0]?.targetAnchorId).toBe("block-second");
  });

  it("leaves body-only matches at the page top", () => {
    expect(searchManual(snapshot, "入水 安全")[0]?.targetAnchorId).toBeUndefined();
  });

  it("requires every query term and supplies highlight-ready excerpts", () => {
    const result = searchManual(snapshot, "入水 安全")[0];
    expect(result.page.id).toBe("body");
    expect(result.excerptParts.some((part) => part.highlighted)).toBe(true);
    expect(highlightSearchText("安全確認", ["安全"])).toEqual([{ text: "安全", highlighted: true }, { text: "確認", highlighted: false }]);
  });

  it("preserves the original manual text in highlighted excerpts", () => {
    expect(highlightSearchText("ＡＢＣ　安全", ["abc"])).toEqual([
      { text: "ＡＢＣ", highlighted: true },
      { text: "　安全", highlighted: false },
    ]);
  });

  it("finds queries whose terms are split across title and body", () => {
    expect(searchManual(snapshot, "業務 安全")[0]).toMatchObject({
      page: { id: "body" },
      matchedIn: "multiple",
    });
  });

  it("keeps normalized search data scoped to each snapshot", () => {
    const refreshed = { ...snapshot, pages: [{ ...snapshot.pages[0], title: "研修" }] };
    expect(searchManual(snapshot, "安全")[0]?.page.id).toBe("title");
    expect(searchManual(refreshed, "研修")[0]?.page.id).toBe("title");
    expect(searchManual(refreshed, "安全").some((result) => result.page.id === "title")).toBe(false);
  });

  it("searches image captions and toggle content and links to the matching source block", () => {
    const searchable: ManualSnapshot = {
      ...snapshot,
      pages: [{
        ...snapshot.pages[2],
        plainText: "写真キャプション 顔つけはゆっくり確認します 息継ぎではクロールの前の手を伸ばします",
        blocks: [
          {
            id: "fold",
            type: "toggle",
            richText: [{ text: "折りたたみ内容", style: { bold: false, italic: false, underline: false, strikethrough: false, code: false, color: "default" } }],
            children: [{
              id: "breathing",
              type: "paragraph",
              richText: [{ text: "息継ぎで前の手が沈むときはクロールの姿勢を確認", style: { bold: false, italic: false, underline: false, strikethrough: false, code: false, color: "default" } }],
              children: [],
            }],
          },
          {
            id: "caption",
            type: "image",
            media: {
              url: "https://assets.example.test/allowed.svg",
              caption: [{ text: "顔つけの練習", style: { bold: false, italic: false, underline: false, strikethrough: false, code: false, color: "default" } }],
            },
            children: [],
          },
        ],
      }],
    };

    expect(searchManual(searchable, "顔つけ").map((result) => result.targetAnchorId)).toContain("block-caption");
    expect(searchManual(searchable, "息継ぎで前の手が沈む")[0]).toMatchObject({
      page: { id: "body" },
      targetAnchorId: "block-breathing",
    });
  });

  it("uses scoped coaching synonyms only for the two requested natural-language searches", () => {
    const coaching: ManualSnapshot = {
      ...snapshot,
      pages: [
        { ...snapshot.pages[0], title: "顔つけ", slug: "face", plainText: "顔を水につける練習" },
        { ...snapshot.pages[2], title: "クロール", slug: "crawl", plainText: "息継ぎと前の手の位置" },
      ],
    };

    expect(searchManual(coaching, "顔を水につけるのが怖い")[0]?.page.slug).toBe("face");
    expect(searchManual(coaching, "息継ぎで前の手が沈む")[0]?.page.slug).toBe("crawl");
  });
});
