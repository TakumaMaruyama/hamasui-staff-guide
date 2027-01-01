import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ManualBlocks } from "../src/components/manual-blocks";
import { ManualRichText } from "../src/components/manual-rich-text";
import { internalManualLinks, notionPageIdFromHref } from "../src/lib/manuals/notion-page-links";
import { richTextFromNotion } from "../src/lib/notion/transform";
import type { ManualSnapshot } from "../src/types/manual";

const style = {
  bold: false,
  italic: false,
  underline: false,
  strikethrough: false,
  code: false,
  color: "default",
};

describe("Notion page links stay inside the already loaded guide", () => {
  const snapshot: ManualSnapshot = {
    rootPageId: "root",
    syncedAt: "test",
    pages: [
      { id: "root", title: "スタッフガイド", slug: "root", breadcrumbs: [], plainText: "", headings: [], blocks: [] },
      { id: "12345678-1234-1234-1234-123456789abc", title: "許可済み記事", slug: "approved", breadcrumbs: [], plainText: "", headings: [], blocks: [] },
    ],
  };

  it("preserves page-mention IDs and extracts IDs only from Notion hosts", () => {
    const rich = richTextFromNotion([{
      type: "mention",
      plain_text: "許可済み記事",
      href: "https://www.notion.so/guide/許可済み記事-12345678123412341234123456789abc",
      mention: { type: "page", page: { id: "12345678-1234-1234-1234-123456789abc" } },
      annotations: {},
    }]);

    expect(rich[0]).toMatchObject({ text: "許可済み記事", pageId: "12345678-1234-1234-1234-123456789abc" });
    expect(notionPageIdFromHref(rich[0].href)).toBe("12345678123412341234123456789abc");
    expect(notionPageIdFromHref("https://attacker.example/page-12345678123412341234123456789abc")).toBeUndefined();
  });

  it("旧要望フォームの本文リンクとブックマークはガイド内の要望画面に向ける", () => {
    const href = "https://forms.gle/HJau3wG4hSxhk4Rr5";
    const html = renderToStaticMarkup(<>
      <ManualRichText value={[{ text: "匿名フォーム", href, style }]} />
      <ManualBlocks pageTitle="テスト" blocks={[{ id: "link", type: "bookmark", url: href, children: [], caption: [] }]} />
    </>);
    expect(html.match(/href="\/request"/g)).toHaveLength(2);
    expect(html).not.toContain("forms.gle");
  });

  it("renders page mentions and ordinary Notion links internally only when the target is loaded", () => {
    const pageLinks = internalManualLinks(snapshot);
    const mentionMarkup = renderToStaticMarkup(
      <ManualRichText
        pageLinks={pageLinks}
        value={[{ text: "記事へ", pageId: "12345678-1234-1234-1234-123456789abc", style }]}
      />,
    );
    const normalMarkup = renderToStaticMarkup(
      <ManualRichText
        pageLinks={pageLinks}
        value={[{
          text: "記事へ",
          href: "https://www.notion.so/guide-12345678123412341234123456789abc",
          style,
        }]}
      />,
    );
    const unapprovedMarkup = renderToStaticMarkup(
      <ManualRichText
        pageLinks={pageLinks}
        value={[{
          text: "未取得記事",
          href: "https://www.notion.so/guide-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
          style,
        }]}
      />,
    );

    expect(mentionMarkup).toContain('href="/manual/approved"');
    expect(normalMarkup).toContain('href="/manual/approved"');
    expect(unapprovedMarkup).not.toContain('href="/manual/');
  });
});
