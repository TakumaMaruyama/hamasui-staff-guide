"use client";

import { ManualLink as Link } from "@/src/components/manual-link";
import { useCallback, useEffect, useRef, useState } from "react";
import { normalizeSearchText } from "@/src/lib/search";
import { history, monthOf, type Post } from "@/src/lib/guide/records";
import { emergencyWords, restrictedPractice } from "@/src/lib/guide/safety-terms";
import { browserKey, errorText, send } from "./client";
import { Composer } from "./composer";
import { SearchResultLink } from "../search-result-link";

export function LessonLinks() {
  return <nav className="guide-links" aria-label="レッスン">
    <Link href="/monthly"><span aria-hidden="true" className="guide-icon guide-icon--calendar" />メニュー例作成</Link>
    <Link href="/reflection"><span aria-hidden="true" className="guide-icon guide-icon--memo" />振り返り</Link>
  </nav>;
}

function Item({ item, posts, refresh, ideas }: { item: Post; posts: Post[]; refresh: () => void; ideas: boolean }) {
  const [busy, setBusy] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [error, setError] = useState("");
  const long = item.body.length > 180 || item.body.split("\n").length > 5;
  const count = posts.filter(row => row.parent === item.id).length;
  const root = item.parent ? posts.find(row => row.id === item.parent) : undefined;
  const topic = "/ideas?topic=" + encodeURIComponent(item.parent || item.id);
  const article = "/manual/" + encodeURIComponent(item.target);
  const when = new Date(item.created).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
  return <article id={item.id} className="guide-item">
    <div className="guide-meta">
      <strong>{item.kind === "返信" ? "試した結果" : category(item)}</strong>
      {item.target !== "reflection" && <time dateTime={item.created}>{when}</time>}
      {item.kind !== "改訂" && item.target && item.target !== "ideas" && item.target !== "reflection" &&
        <SearchResultLink href={item.target === "monthly" ? "/monthly" : article}>対象ページ</SearchResultLink>}
    </div>
    {root && <Link href={topic} className="guide-parent">元の投稿を見る</Link>}
    <p className={long && !expanded ? "guide-preview" : undefined}>{item.body}</p>
    {long && <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
      {expanded ? "閉じる" : "全文を読む"}
    </button>}
    {item.kind === "改訂" ? <SearchResultLink href={article} className="guide-update">更新した記事を見る →</SearchResultLink> :
      <div className="guide-actions guide-post-actions">
      <button type="button" aria-pressed={item.liked} disabled={busy || item.liked} onClick={async () => {
        setBusy(true);
        try {
          await send("react", { id: item.id, browser: browserKey() });
          refresh();
        } catch (error) { setError(errorText(error)); }
        finally { setBusy(false); }
      }}>参考になった {item.reactions}</button>
      {ideas && !item.parent && item.target === "ideas" && !emergencyWords.test(item.body) && !restrictedPractice.test(item.body) && <Link href={"/monthly?idea=" + encodeURIComponent(item.id)}>メニュー例の候補にする</Link>}
      <Composer parent={item.parent || item.id} onChange={refresh} />
    </div>}
    {!item.parent && count > 0 && <Link className="guide-parent" href={topic}>報告を見る（{count}件） →</Link>}
    {error && <p role="alert">{error}</p>}
  </article>;
}

function History({ posts }: { posts: Post[] }) {
  const [month, setMonth] = useState(monthOf(new Date().toISOString()));
  const changes = history(posts.map(row => ({ ...row, state: "公開" })), month);
  return <details className="guide-history">
    <summary>みんなで変えたところ</summary>
    <label>対象月<select value={month} onChange={event => setMonth(event.target.value)}>
      {[...new Set([monthOf(new Date().toISOString()), ...posts.map(row => monthOf(row.created))])].sort().reverse()
        .map(item => <option key={item} value={item}>{item.slice(0, 4)}年{Number(item.slice(5))}月</option>)}
    </select></label>
    <p>共有されたアイデア {changes.ideas.length}件 ・ 改訂 {changes.revisions.length}件 ・ 追加した練習例 {changes.examples.length}件</p>
    {changes.revisions.map(row => <Link key={row.id} href={"/manual/" + encodeURIComponent(row.target)}>{row.body}</Link>)}
    {changes.examples.map(row => <Link key={row.id} href={"/ideas?topic=" + row.id}>{row.body}</Link>)}
  </details>;
}

const categories = ["すべて", "振り返り", "アイデア・要望", "マニュアル更新"] as const;

function category(item: Post) {
  if (item.kind === "改訂") return "マニュアル更新";
  return item.target === "reflection" ? "振り返り" : "アイデア・要望";
}

export function Feed({ topic, query, terms = [], ideas = false, all = false }: {
  topic?: string; query?: string; terms?: string[]; ideas?: boolean; all?: boolean;
}) {
  const [limit, setLimit] = useState(3);
  const [selected, setSelected] = useState<typeof categories[number]>("すべて");
  const [rows, setRows] = useState<Post[]>();
  const [error, setError] = useState("");
  const [filter, setFilter] = useState("");
  const requestId = useRef(0);
  const refresh = useCallback(async () => {
    const seq = ++requestId.current;
    try {
      const result = await send<{ posts: Post[] }>("posts", { browser: browserKey() });
      if (seq === requestId.current) {
        setRows(result.posts);
        setError("");
      }
    } catch (error) {
      if (seq === requestId.current) {
        setRows(undefined);
        setError(errorText(error));
      }
    }
  }, []);
  useEffect(() => {
    queueMicrotask(() => void refresh());
    const onVisible = () => { if (document.visibilityState === "visible") void refresh(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { document.removeEventListener("visibilitychange", onVisible); };
  }, [refresh]);
  const posts = rows ?? [];
  const results = topic ? posts.filter(row => row.id === topic || row.parent === topic).reverse()
    : query ? posts.filter(post => post.kind !== "改訂" && terms.some(term => normalizeSearchText(post.body).includes(term)))
    : ideas ? posts.filter(row => row.target === "ideas" && row.kind === "投稿" && row.body.includes(filter))
    : all ? posts.filter(row => selected === "すべて" || category(row) === selected)
    : posts.slice(0, limit);
  return <section id={!ideas && !query ? "latest" : undefined} className="guide-panel" aria-label={query ? "スタッフの実践例" : ideas ? "アイデア図鑑" : "新着"}>
    <div className="section-heading">
      <h2>{query ? "スタッフの実践例" : ideas ? "そのアイデア、いただきます！" : "新着"}</h2>
      <div className="guide-actions">
        {(all || ideas || query) && <button type="button" onClick={refresh}>更新</button>}
        {!query && !ideas && !all && <Link href="/latest">すべて見る →</Link>}
      </div>
    </div>
    {!topic && <Composer target={ideas ? "ideas" : ""} onChange={refresh} />}
    {all && <fieldset className="guide-options">
      <legend>新着の種類</legend>
      {categories.map(name => <label key={name}>
        <input type="radio" name="category" checked={selected === name} onChange={() => setSelected(name)} />
        {name}
      </label>)}
    </fieldset>}
    {query && <small>スタッフの工夫や体験です。公式の手順は上のマニュアルで確認してください。</small>}
    {ideas && !topic && <label>声かけや練習を探す<input type="search" value={filter} onChange={event => setFilter(event.target.value)} /></label>}
    {topic && <Link href="/ideas">図鑑に戻る</Link>}
    {error ? <p role="status">{error}</p> : !rows ? <p>読み込み中…</p> : !results.length ?
      <p>{topic ? "この話題は公開されていません。" : query ? "該当する実践例はありません。" : "まだ投稿はありません。"}</p> :
      results.map(item => <Item key={item.id} item={item} posts={posts} refresh={refresh} ideas={ideas} />)}
    {!query && !ideas && !all && posts.length > limit && <button className="guide-load" type="button" onClick={() => setLimit(value => value + 10)}>
      さらに{Math.min(10, posts.length - limit)}件見る ＋
    </button>}
    {!query && !ideas && <div className="guide-actions guide-more"><Link href="/ideas">そのアイデア、いただきます！</Link><History posts={posts} /></div>}
  </section>;
}
