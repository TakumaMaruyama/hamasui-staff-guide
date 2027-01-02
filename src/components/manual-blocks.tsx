import { mediaHref } from "@/src/lib/manuals/media";
import { ManualLink as Link } from "@/src/components/manual-link";
import { Fragment, type ReactNode } from "react";
import { blockAnchorId } from "@/src/lib/manuals/presentation";
import type {
  ManualBlock,
  ManualTableBlock,
  ManualTableRowBlock,
} from "@/src/types/manual";
import type { InternalManualLinks } from "@/src/lib/manuals/notion-page-links";
import { ImageLightbox } from "./image-lightbox";
import { ManualRichText, oldRequestForm, richTextPlain } from "./manual-rich-text";

type ManualBlocksProps = {
  blocks: ManualBlock[];
  pageTitle: string;
  pageSlug?: string;
  pageLinks?: InternalManualLinks;
};

function manualHref(slug?: string): string | undefined {
  return slug ? `/manual/${encodeURIComponent(slug)}` : undefined;
}

function safeMediaUrl(value?: string): string | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) ? value : undefined;
  } catch {
    return undefined;
  }
}

function BlockChildren({
  block,
  pageTitle,
  pageSlug,
  pageLinks,
}: {
  block: ManualBlock;
  pageTitle: string;
  pageSlug?: string;
  pageLinks?: InternalManualLinks;
}) {
  if (block.children.length === 0) return null;
  return <ManualBlocks blocks={block.children} pageTitle={pageTitle} pageSlug={pageSlug} pageLinks={pageLinks} />;
}

function TableBlock({
  block,
  pageLinks,
}: {
  block: ManualTableBlock;
  pageLinks?: InternalManualLinks;
}) {
  const rows = block.children.filter(
    (child): child is ManualTableRowBlock => child.type === "table_row",
  );
  if (rows.length === 0) return null;
  return (
    // 横長の表をキーボードでスクロールできるようフォーカス可能にする。
    // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
    <div className="manual-table" role="region" aria-label="表。左右にスクロールできます。" tabIndex={0}>
      <table>
        <tbody>
          {rows.map((row, rowIndex) => (
              <tr id={blockAnchorId(row.id)} key={row.id}>
              {row.cells.map((cell, cellIndex) => {
                const isHeader =
                  (block.hasColumnHeader && rowIndex === 0) ||
                  (block.hasRowHeader && cellIndex === 0);
                const Cell = isHeader ? "th" : "td";
                return (
                  <Cell key={`${row.id}-${cellIndex}`} scope={isHeader ? (rowIndex === 0 ? "col" : "row") : undefined}>
                    <ManualRichText value={cell} pageLinks={pageLinks} />
                  </Cell>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SingleBlock({
  block,
  pageTitle,
  pageSlug,
  pageLinks,
}: {
  block: ManualBlock;
  pageTitle: string;
  pageSlug?: string;
  pageLinks?: InternalManualLinks;
}): ReactNode {
  const anchor = blockAnchorId(block.id);
  switch (block.type) {
    case "paragraph":
      return (
        <>
          <p id={anchor} className={block.richText.length === 0 ? "empty-paragraph" : undefined}>
            <ManualRichText value={block.richText} pageLinks={pageLinks} />
          </p>
          <BlockChildren block={block} pageTitle={pageTitle} pageSlug={pageSlug} pageLinks={pageLinks} />
        </>
      );
    case "heading_1":
    case "heading_2":
    case "heading_3": {
      const level = Number(block.type.slice(-1));
      const content = <ManualRichText value={block.richText} pageLinks={pageLinks} />;
      const children = <BlockChildren block={block} pageTitle={pageTitle} pageSlug={pageSlug} pageLinks={pageLinks} />;
      if (block.isToggleable) {
        const Heading = level === 1 ? "h2" : level === 2 ? "h3" : "h4";
        return <details className="manual-toggle manual-toggle--heading" id={anchor}>
          <summary><Heading>{content}</Heading></summary>{children}
        </details>;
      }
      if (level === 1) return <section><h2 id={anchor}>{content}</h2>{children}</section>;
      if (level === 2) return <section><h3 id={anchor}>{content}</h3>{children}</section>;
      return <section><h4 id={anchor}>{content}</h4>{children}</section>;
    }
    case "toggle":
      return (
        <details className={richTextPlain(block.richText).startsWith("メニューで使える練習例")
          ? "manual-toggle manual-practice" : "manual-toggle"} id={anchor}>
          <summary><ManualRichText value={block.richText} pageLinks={pageLinks} /></summary>
          <BlockChildren block={block} pageTitle={pageTitle} pageSlug={pageSlug} pageLinks={pageLinks} />
        </details>
      );
    case "quote":
      return (
        <blockquote>
          <ManualRichText value={block.richText} pageLinks={pageLinks} />
          <BlockChildren block={block} pageTitle={pageTitle} pageSlug={pageSlug} pageLinks={pageLinks} />
        </blockquote>
      );
    case "to_do":
      return (
        <div className="manual-todo" id={anchor}>
          <span aria-hidden="true">
            {block.checked ? "☑" : "☐"}
          </span>
          <span><span className="sr-only">{block.checked ? "完了: " : "未完了: "}</span><ManualRichText value={block.richText} pageLinks={pageLinks} /></span>
        </div>
      );
    case "callout":
      return (
        <aside id={anchor} className={`manual-callout manual-callout--${block.color ?? "default"}`}>
          <span aria-hidden="true">{block.icon ?? "i"}</span>
          <div>
            <ManualRichText value={block.richText} pageLinks={pageLinks} />
            <BlockChildren block={block} pageTitle={pageTitle} pageSlug={pageSlug} pageLinks={pageLinks} />
          </div>
        </aside>
      );
    case "divider":
      return <hr id={anchor} />;
    case "image": {
      const src = mediaHref(block, pageSlug);
      const caption = richTextPlain(block.media.caption);
      return src ? (
          <ImageLightbox
            key={`${block.id}-${src}`}
          src={src}
          alt={caption || `${pageTitle}の説明画像`}
          caption={caption || undefined}
            id={anchor}
            fallbackHref={manualHref(pageSlug)}
        />
      ) : (
          <figure id={anchor} className="manual-image-fallback">
            <p>画像を表示できません。Notionの画像URLが更新されている可能性があります。</p>
            {caption ? <figcaption>{caption}</figcaption> : null}
            {manualHref(pageSlug) ? <a href={manualHref(pageSlug)}>この画像を含むマニュアルを開く</a> : null}
          </figure>
      );
    }
    case "video": {
      const src = mediaHref(block, pageSlug);
      const caption = richTextPlain(block.media.caption);
      const isDirectVideo = src
        ? /\.(mp4|webm|ogg)(?:$|[?#])/i.test(`${block.media.url} ${block.media.name ?? ""}`)
        : false;
      return src ? (
        <figure className="manual-media" id={anchor}>
          {isDirectVideo ? (
            <>
              {/* Notion APIは字幕trackを提供しないため、画面上のcaptionを併記する。 */}
              {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
              <video controls preload="metadata">
                <source src={src} />
                ご利用のブラウザでは動画を再生できません。
              </video>
            </>
          ) : (
            <a className="manual-file" href={src} target="_blank" rel="noopener noreferrer">
              <span aria-hidden="true">VIDEO</span>
              <span>{caption || "動画を開く"}<span className="sr-only">（新しいタブで開きます）</span></span>
            </a>
          )}
          {caption ? <figcaption>{caption}</figcaption> : null}
        </figure>
      ) : (
        <div className="manual-media-fallback" id={anchor}>動画を表示できません。</div>
      );
    }
    case "file":
    case "pdf": {
      const href = mediaHref(block, pageSlug);
      const caption = richTextPlain(block.media.caption);
      return href ? (
        <a id={anchor} className="manual-file" href={href} target="_blank" rel="noopener noreferrer">
          <span aria-hidden="true">{block.type === "pdf" ? "PDF" : "FILE"}</span>
          <span>{caption || block.media.name || "ファイルを開く"}<span className="sr-only">（新しいタブで開きます）</span></span>
        </a>
      ) : (
        <div className="manual-media-fallback" id={anchor}>ファイルを表示できません。</div>
      );
    }
    case "bookmark": {
      if (block.url === oldRequestForm) {
        return <Link id={anchor} className="manual-bookmark" href="/request">要望を送る</Link>;
      }
      const href = safeMediaUrl(block.url);
      const label = richTextPlain(block.caption) || block.url || "参考リンク";
      return href ? (
        <a id={anchor} className="manual-bookmark" href={href} target="_blank" rel="noopener noreferrer">
          <span>{label}<span className="sr-only">（新しいタブで開きます）</span></span><span aria-hidden="true">↗</span>
        </a>
      ) : (
        <p id={anchor}>{label}</p>
      );
    }
    case "code":
      return (
        <figure className="manual-code">
          <pre id={anchor}><code><ManualRichText value={block.richText} pageLinks={pageLinks} /></code></pre>
          {block.caption.length ? <figcaption><ManualRichText value={block.caption} pageLinks={pageLinks} /></figcaption> : null}
        </figure>
      );
    case "table":
      return <TableBlock block={block} pageLinks={pageLinks} />;
    case "table_row":
      return (
        <div className="manual-table-row-fallback" id={anchor}>
          {block.cells.map((cell, index) => <span key={`${block.id}-${index}`}><ManualRichText value={cell} pageLinks={pageLinks} /></span>)}
        </div>
      );
    case "column_list":
      return <div id={anchor} className="manual-columns"><BlockChildren block={block} pageTitle={pageTitle} pageSlug={pageSlug} pageLinks={pageLinks} /></div>;
    case "column":
      return <div id={anchor} className="manual-column"><BlockChildren block={block} pageTitle={pageTitle} pageSlug={pageSlug} pageLinks={pageLinks} /></div>;
    case "synced_block":
      return <div id={anchor}><BlockChildren block={block} pageTitle={pageTitle} pageSlug={pageSlug} pageLinks={pageLinks} /></div>;
    case "child_page":
      return (
        <Link id={anchor} className="child-page-link" href={`/manual/${encodeURIComponent(block.slug)}`}>
          <span><strong>{block.title}</strong><small>関連するマニュアル</small></span>
          <span aria-hidden="true">→</span>
        </Link>
      );
    case "link_to_page":
      return block.title && block.slug ? (
        <Link id={anchor} className="child-page-link" href={`/manual/${encodeURIComponent(block.slug)}`}>
          <span><strong>{block.title}</strong><small>関連するマニュアル</small></span>
          <span aria-hidden="true">→</span>
        </Link>
      ) : (
        <div id={anchor} className="manual-unsupported" role="note">
          このリンク先はアプリ内で表示できません。Notionで確認してください。
        </div>
      );
    case "child_database":
      return (
        <div id={anchor} className="manual-unsupported">
          <strong>{block.title}</strong>
          {block.children.length > 0 ? (
              <BlockChildren block={block} pageTitle={pageTitle} pageSlug={pageSlug} pageLinks={pageLinks} />
          ) : (
            <p>
              {block.isLoaded
                ? "登録されたマニュアルはありません。"
                : "この一覧はNotionで確認してください。"}
            </p>
          )}
        </div>
      );
    case "unsupported":
      return (
        <div id={anchor} className="manual-unsupported" role="note">
          この形式の内容はアプリ内で表示できません。Notionで確認してください。
        </div>
      );
  }
}

export function ManualBlocks({ blocks, pageTitle, pageSlug, pageLinks }: ManualBlocksProps) {
  const rendered: ReactNode[] = [];
  let index = 0;

  while (index < blocks.length) {
    const block = blocks[index];
    if (block.type === "bulleted_list_item" || block.type === "numbered_list_item") {
      const type = block.type;
      const items = [];
      while (index < blocks.length && blocks[index].type === type) {
        const item = blocks[index];
        if (item.type !== type) break;
        items.push(
          <li id={blockAnchorId(item.id)} key={item.id}>
            <ManualRichText value={item.richText} pageLinks={pageLinks} />
            <BlockChildren block={item} pageTitle={pageTitle} pageSlug={pageSlug} pageLinks={pageLinks} />
          </li>,
        );
        index += 1;
      }
      const List = type === "bulleted_list_item" ? "ul" : "ol";
      rendered.push(<List key={`${type}-${block.id}`}>{items}</List>);
      continue;
    }

    rendered.push(<Fragment key={block.id}>{SingleBlock({ block, pageTitle, pageSlug, pageLinks })}</Fragment>);
    index += 1;
  }

  return rendered;
}
