import type { ReactNode } from "react";
import { ManualLink as Link } from "@/src/components/manual-link";
import { notionPageIdFromHref, type InternalManualLinks } from "@/src/lib/manuals/notion-page-links";
import type { ManualRichText as ManualRichTextValue } from "@/src/types/manual";

const NOTION_COLORS = new Set([
  "gray",
  "brown",
  "orange",
  "yellow",
  "green",
  "blue",
  "purple",
  "pink",
  "red",
  "gray_background",
  "brown_background",
  "orange_background",
  "yellow_background",
  "green_background",
  "blue_background",
  "purple_background",
  "pink_background",
  "red_background",
]);

export const oldRequestForm = "https://forms.gle/HJau3wG4hSxhk4Rr5";

function safeHref(href?: string): string | undefined {
  if (!href) return undefined;
  if (href.startsWith("/") && !href.startsWith("//") && !href.startsWith("/\\")) return href;
  try {
    const url = new URL(href);
    return ["http:", "https:", "mailto:", "tel:"].includes(url.protocol) ? href : undefined;
  } catch {
    return undefined;
  }
}

function StyledText({ value, pageLinks }: { value: ManualRichTextValue; pageLinks?: InternalManualLinks }) {
  let content: ReactNode = value.text;
  if (value.style.code) content = <code>{content}</code>;
  if (value.style.bold) content = <strong>{content}</strong>;
  if (value.style.italic) content = <em>{content}</em>;
  if (value.style.underline) content = <u>{content}</u>;
  if (value.style.strikethrough) content = <s>{content}</s>;

  const targetPageId = value.pageId?.replaceAll("-", "").toLowerCase()
    ?? notionPageIdFromHref(value.href);
  const internalPage = targetPageId ? pageLinks?.[targetPageId] : undefined;
  const href = safeHref(value.href);
  if (href === oldRequestForm || value.text === oldRequestForm) {
    content = <Link href="/request">要望を送る</Link>;
  } else if (internalPage) {
    content = (
      <Link href={`/manual/${encodeURIComponent(internalPage.slug)}`}>
        {content}
      </Link>
    );
  } else if (href) {
    const opensNewTab = /^https?:/i.test(href);
    content = (
      <a href={href} target={opensNewTab ? "_blank" : undefined} rel={opensNewTab ? "noopener noreferrer" : undefined}>
        {content}
        {opensNewTab ? <span className="sr-only">（新しいタブで開きます）</span> : null}
      </a>
    );
  }

  const color = NOTION_COLORS.has(value.style.color) ? value.style.color : "default";
  return <span className={`notion-color notion-color--${color}`}>{content}</span>;
}

export function ManualRichText({ value, pageLinks }: { value: ManualRichTextValue[]; pageLinks?: InternalManualLinks }) {
  return value.map((part, index) => <StyledText value={part} pageLinks={pageLinks} key={`${index}-${part.text}`} />);
}

export function richTextPlain(value: ManualRichTextValue[]): string {
  return value.map((part) => part.text).join("");
}
