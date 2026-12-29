"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { choices, courses, defaults, focusOptions, type Course, type Plan, type Proposal, type Settings, type SavedPlan } from "@/src/lib/guide/menu";
import { monthOf } from "@/src/lib/guide/records";
import { send, errorText, RateLimited } from "./client";
import { Composer } from "./composer";

type Draft = { plan: Plan; signature: string };
type DraftResult = { draft: Draft; adjusted?: Draft; proposal?: Proposal; trendError?: boolean };
type Change = { round: number; index: number; condition: string; candidate?: Draft };

export function Monthly({ course, idea }: { course: Course; idea?: string }) {
  const [records, setRecords] = useState<SavedPlan[]>([]);
  const [options, setOptions] = useState<Settings>({
    course, ...defaults(course), group: "", focus: "", month: monthOf(new Date().toISOString()),
  });
  const [focus, setFocus] = useState("");
  const [drafts, setDrafts] = useState<DraftResult>();
  const [current, setCurrent] = useState<Draft>();
  const [change, setChange] = useState<Change>();
  const [saved, setSaved] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const key = useRef("");
  const running = useRef(false);

  useEffect(() => {
    let active = true;
    send<{ plans: SavedPlan[] }>("plans").then(result => {
      if (active) setRecords(result.plans);
    }).catch(error => { if (active) setError(errorText(error)); });
    return () => { active = false; };
  }, []);

  function edit(update: Partial<Settings>) {
    setOptions({ ...options, ...update });
    setDrafts(undefined);
    setCurrent(undefined);
    setChange(undefined);
    setSaved("");
    setError("");
    key.current = "";
  }

  function select(draft: Draft) {
    setCurrent(draft);
    setChange(undefined);
    setSaved("");
    setError("");
    key.current = "";
  }

  async function run(task: () => Promise<void>) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError("");
    try { await task(); }
    catch (error) {
      if (error instanceof RateLimited) key.current = "";
      setError(errorText(error));
    }
    finally { running.current = false; setBusy(false); }
  }

  const plan = current?.plan;
  return <>
    <section className="guide-panel">
      {!!records.length && <details className="guide-history">
        <summary>保存した月間案を開く</summary>
        {records.map(({ id, plan }, index) => <button type="button" key={id} disabled={busy} onClick={() => {
          const draft = { plan, signature: "" };
          select(draft);
          setDrafts({ draft });
          setSaved(id);
        }}>{plan.course} ・ {plan.group} ・ {plan.month} ・ 版 {records.length - index}</button>)}
      </details>}
      {idea && <p><Link href={"/ideas?topic=" + encodeURIComponent(idea)}>選んだアイデアを確認</Link> ・ 公式の練習に合う場合に案へ取り入れます。</p>}
      <form onSubmit={event => {
        event.preventDefault();
        void run(async () => {
          const answer = await send<DraftResult>("draft", { ...options, idea });
          setDrafts(answer);
          select(answer.draft);
        });
      }}>
        <fieldset disabled={busy}>
          <legend>レッスンの条件</legend>
          <div className="guide-fields">
            <label>コース<select value={options.course} onChange={event => {
              const course = event.target.value as Course;
              setFocus("");
              edit({ course, ...defaults(course), focus: "" });
            }}>{courses.map(course => <option key={course}>{course}</option>)}</select></label>
            <label>クラス名<input placeholder="例：水曜 16時" maxLength={40} value={options.group} onChange={event => edit({ group: event.target.value })} /></label>
            <label>対象月<input type="month" required value={options.month} onChange={event => edit({ month: event.target.value })} /></label>
            {(["people", "minutes", "count"] as const).map((field, index) => <label key={field}>
              {["人数", "1回の時間（分）", "月の回数"][index]}
              <input type="number" required min={[1, 10, 1][index]} max={[100, 180, 12][index]} value={options[field]} onChange={event => edit({ [field]: Number(event.target.value) })} />
            </label>)}
            <label>今月の重点<select value={focus} onChange={event => {
              setFocus(event.target.value);
              edit({ focus: event.target.value === "その他" ? "" : event.target.value });
            }}>
              <option value="">おまかせ</option>
              {focusOptions[options.course].map(item => <option key={item}>{item}</option>)}
              <option>その他</option>
            </select></label>
            {focus === "その他" && <label>重点を入力<input value={options.focus} required maxLength={80} onChange={event => edit({ focus: event.target.value })} /></label>}
          </div>
        </fieldset>
        <small>クラス名を入れると前月の振り返りを使えます。試作にはコースだけで十分です。</small>
        <button className="guide-primary" disabled={busy}>{busy ? "確認中…" : "月間案を作る"}</button>
      </form>
      <Composer target="monthly" />
    </section>
    {error && <p role="alert" className="guide-notice">{error}</p>}
    {drafts && current && plan && <section className="guide-panel">
      <h2>{plan.month} ・ {plan.course} {plan.group}</h2>
      <p>{plan.people}人 ・ 各回{plan.minutes}分 ・ 月{plan.count}回</p>
      {drafts.trendError && <p>前月の分析を利用できません。通常案を表示しています。</p>}
      {drafts.proposal && drafts.adjusted && <aside className="guide-notice">
        <h3>前月の振り返りから</h3>
        <p>{drafts.proposal.reason}</p>
        <p>{drafts.proposal.change}</p>
        <div className="guide-actions">
          <button type="button" disabled={busy} onClick={() => select(drafts.adjusted!)}>反映する</button>
          <button type="button" disabled={busy} onClick={() => select(drafts.draft)}>通常案を作る</button>
        </div>
      </aside>}
      <p>{plan.reason ? "前月の提案を反映中" : "通常案"} ・ 重点 {plan.focus || plan.rounds[0][3].name}</p>
      {plan.rounds.map((row, i) => <section className="guide-round" key={i}>
        <div className="section-heading">
          <h3>第{i + 1}回 ・ {plan.minutes}分</h3>
          {saved ? <Link href={"/reflection?plan=" + saved + "&round=" + (i + 1)}>この回を振り返る</Link> :
            <small>保存後に振り返れます</small>}
        </div>
        <ol>{row.map((exercise, j) => <li key={j}>
          <b>{exercise.minutes}分</b>
          <div>{exercise.href ? <Link href={exercise.href}>{exercise.name}</Link> : exercise.name}
            {exercise.focus && <small> ・ 重点</small>}
            {exercise.note && <p>{exercise.note}</p>}
            {exercise.idea && <p><Link href={"/ideas?topic=" + exercise.idea}>スタッフの工夫を開く</Link></p>}
          </div>
          {current.signature && j >= 1 && j <= 3 && <button type="button" disabled={busy} onClick={() => {
            setChange({ round: i + 1, index: j, condition: choices[0] });
            setError("");
          }}>変更</button>}
          {change?.round === i + 1 && change.index === j && <div className="guide-adjust">
            <label>変更条件<select disabled={busy} value={change.condition} onChange={event => setChange({ ...change, candidate: undefined, condition: event.target.value })}>
              {choices.map(choice => <option key={choice}>{choice}</option>)}
            </select></label>
            <button type="button" disabled={busy} onClick={() => run(async () => {
              const candidate = await send<Draft>("replace", { ...current, round: change.round, index: j, condition: change.condition });
              setChange({ ...change, candidate });
            })}>AIで候補を出す</button>
            {change.candidate && <div className="guide-notice">
              <p>変更前 {exercise.name} {exercise.minutes}分</p>
              <p>変更後 {change.candidate.plan.rounds[i][j].name} {exercise.minutes}分</p>
              <p>{change.candidate.plan.rounds[i][j].note}</p>
              <button type="button" disabled={busy} onClick={() => run(async () => {
                await send("adopt", { ...change.candidate! });
                select(change.candidate!);
              })}>採用する</button>
            </div>}
            <button type="button" disabled={busy} onClick={() => setChange(undefined)}>元の練習に戻す</button>
            {error && <p role="alert">{error}</p>}
          </div>}
        </li>)}</ol>
      </section>)}
      {!plan.group && <p>クラス名を入力し、案を作り直すと保存できます。</p>}
      {saved ? <p role="status">クラスの月間案を保存しました。</p> :
        <button className="guide-primary" disabled={!plan.group || busy} type="button" onClick={() => run(async () => {
          const retry = Boolean(key.current);
          key.current ||= crypto.randomUUID();
          setSaved((await send<{ id: string }>("save", { ...current, key: key.current, retry })).id);
        })}>月間案を保存</button>}
      {error && <p role="alert">{error}</p>}
    </section>}
  </>;
}
