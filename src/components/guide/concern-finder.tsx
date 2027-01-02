"use client";

import { ManualLink as Link } from "@/src/components/manual-link";
import { useEffect, useState } from "react";
import { fields, findConcerns, type Concern } from "@/src/lib/guide/concerns";
import { emergencyWords } from "@/src/lib/guide/safety-terms";
import { normalizeSearchText } from "@/src/lib/search";

const pageSize = 8;

const answerHeading = /^(見るところ|試すこと|声かけ|確認|進め方|声かけ・合図|伝え方の例|次の対応)\u3000(.+)$/;

function ConcernAnswer({ answer }: { answer: string }) {
  const sections: { heading?: string; lines: string[] }[] = [];
  for (const line of answer.split(/\r?\n/)) {
    const match = line.match(answerHeading);
    if (match) sections.push({ heading: match[1], lines: [match[2]] });
    else if (sections.length) sections[sections.length - 1].lines.push(line);
    else sections.push({ lines: [line] });
  }
  return <div className="concern-answer">
    {sections.map(({ heading, lines }, index) => (
      <div key={index}>
        {heading && <h3>{heading}</h3>}
        <p>{lines.join("\n")}</p>
      </div>
    ))}
  </div>;
}

export function ConcernFinder({ entries }: { entries: Concern[] }) {
  const [params, setParams] = useState(() => new URLSearchParams());
  useEffect(() => {
    const restore = () => setParams(new URLSearchParams(window.location.search));
    restore();
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, []);
  const field = fields.find(value => value === params.get("field")) ?? fields[0];
  const query = (params.get("q") ?? "").slice(0, 120);
  const selected = params.get("open");
  const scoped = entries.filter(item => item.field === field);
  const topics = [...new Set(scoped.map(item => item.topic))];
  const topic = topics.find(value => value === params.get("topic"));
  const searching = !!query.trim();
  const urgent = emergencyWords.test(normalizeSearchText(query));
  const matches = searching ? findConcerns(entries, query)
    : topic ? scoped.filter(item => item.topic === topic) : scoped.slice(0, 4);
  const limit = Math.min(matches.length, Math.max(pageSize, Number(params.get("limit")) || 0));

  function update(values: Record<string, string>) {
    const next = new URLSearchParams(params.toString());
    for (const [name, value] of Object.entries(values)) {
      if (value) next.set(name, value);
      else next.delete(name);
    }
    window.history.replaceState(null, "", "?" + next.toString());
    setParams(next);
  }

  const searchHref = "/search" + (searching ? "?q=" + encodeURIComponent(query) : "");
  return (
    <section className="concern-finder">
      <input type="search" aria-label="4分野の悩みを検索" autoComplete="off" maxLength={120}
        placeholder="例　息継ぎ、泳力差、コース変更" value={query}
        onChange={event => update({ q: event.target.value, open: "", limit: "" })} />
      <div className="concern-fields" role="group" aria-label="悩みの分野">
        {fields.map(value => <button key={value} type="button" aria-pressed={!searching && field === value}
          onClick={() => update({ field: value, q: "", topic: "", open: "", limit: "" })}>{value}</button>)}
      </div>
      {urgent ? <Link className="concern-urgent" href="/emergency">安全・緊急対応の公式手順を確認</Link>
        : !entries.length || (!searching && !scoped.length) ? <p>悩みの一覧を確認できません。<Link href={searchHref}>マニュアルを検索</Link></p>
        : <>
          <div className="section-heading">
            <h2>{searching ? "全分野の検索結果" : topic ?? "よくある悩み"}</h2>
            {searching && <span role="status">{matches.length}件</span>}
            {!searching && topic && <button type="button" onClick={() => update({ topic: "", open: "", limit: "" })}>テーマ一覧へ</button>}
          </div>
          {matches.slice(0, limit).map(item => (
            <article className="concern-question" key={item.id}>
              <button type="button" aria-expanded={selected === item.id} aria-controls={"answer-" + item.id}
                onClick={() => update({ open: selected === item.id ? "" : item.id })}>
                <span>{searching && <small>{item.field} ・ {item.topic}</small>}{item.question}</span>
                <span aria-hidden="true">{selected === item.id ? "−" : "＋"}</span>
              </button>
              <div id={"answer-" + item.id} hidden={selected !== item.id}>
                {item.urgent && <Link className="concern-urgent" href="/emergency">安全・緊急時対応を確認 →</Link>}
                <ConcernAnswer answer={item.answer} />
                {item.links.map(link => <Link key={link.href} href={link.href}>{link.title}を開く →</Link>)}
              </div>
            </article>
          ))}
          {limit < matches.length && <button className="concern-more" type="button"
            onClick={() => update({ limit: String(limit + pageSize) })}>さらに表示</button>}
          {!matches.length && <p>該当する悩みは見つかりませんでした。<Link href={searchHref}>マニュアルを検索</Link></p>}
          {!searching && !topic && <>
            <h2>テーマから探す</h2>
            <div className="concern-topics">
              {topics.map(value => <button key={value} type="button"
                onClick={() => update({ topic: value, open: "", limit: "" })}>{value}<span aria-hidden="true">→</span></button>)}
            </div>
          </>}
        </>}
    </section>
  );
}
