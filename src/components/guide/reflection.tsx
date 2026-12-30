"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { levels, results, noteNames, reflectionCourses, type SavedPlan, type Feedback, type DirectFeedback } from "@/src/lib/guide/menu";
import { send, errorText, RateLimited } from "./client";
import type { Receipt } from "./composer";
type Saved = { published: false; retryPublication: boolean } | ({ published: true } & Receipt);
type ReviewValue = Feedback | DirectFeedback;
export function Reflection({ initial, round }: { initial: string; round: number }) {
  const [direct, setDirect] = useState(!initial);
  const [history, setHistory] = useState<DirectFeedback[]>([]);
  const [formId, setFormId] = useState(0);
  const [plans, setPlans] = useState<SavedPlan[]>();
  const [id, setId] = useState(initial);
  const [selected, setSelected] = useState(round);
  const [locked, setLocked] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    send<{ plans: SavedPlan[]; direct: DirectFeedback[] }>("plans").then(result => {
      if (active) {
        setPlans(result.plans);
        setHistory(result.direct);
      }
    }).catch(error => { if (active) setError(errorText(error)); });
    return () => { active = false; };
  }, []);
  const record = plans?.find(row => row.id === id);
  const exercises = record?.plan.rounds[selected - 1];
  return <section className="guide-panel">
    {error && <p role="alert">{error}</p>}
    {(!!plans?.length || !direct) && <div className="guide-actions reflection-mode">
      <button type="button" disabled={locked} aria-pressed={direct} onClick={() => setDirect(true)}>メニューなしで振り返る</button>
      {!!plans?.length && <button type="button" disabled={locked} aria-pressed={!direct} onClick={() => setDirect(false)}>月間メニューから選ぶ</button>}
    </div>}
    {direct && <Review key={formId} onLock={setLocked} onSaved={value => {
      if ("date" in value) setHistory(items => [value, ...items]);
    }} onNext={() => setFormId(value => value + 1)} />}
    {!direct && !plans && !error && <p>クラスの記録を確認中…</p>}
    {!direct && plans && !plans.length && <p>保存済みの月間案がありません。<button type="button" onClick={() => setDirect(true)}>メニューなしで振り返る</button></p>}
    {!direct && !!plans?.length && <>
      <label>クラスと対象月<select disabled={locked} value={record?.id ?? ""} onChange={event => { setId(event.target.value); setSelected(0); }}>
        <option value="">選択してください</option>
        {plans.map(({ id, plan }, index) => <option key={id} value={id}>
          {plan.course} ・ {plan.group} ・ {plan.month} ・ 版 {plans.length - index}
        </option>)}
      </select></label>
      {record && <label>実施回<select disabled={locked} value={exercises ? selected : 0} onChange={event => setSelected(Number(event.target.value))}>
        <option value={0}>選択してください</option>
        {record.plan.rounds.map((_, index) => <option key={index} value={index + 1}>第{index + 1}回</option>)}
      </select></label>}
      {initial && !exercises && <p>クラスと実施回を選び直してください。</p>}
      {record && exercises && <Review key={id + "-" + selected} record={record} round={selected} onLock={setLocked} onSaved={value => {
        if ("round" in value) setPlans(plans?.map(item => item.id === record.id ? { ...item, feedback: [...item.feedback, value] } : item));
      }} />}
      {record && <details className="guide-history">
        <summary>この版の振り返り {record.feedback.length}件</summary>
        {record.feedback.map((item, index) => <article key={index} className="guide-item">
          <strong>第{item.round}回 ・ {item.status} ・ {item.level}</strong>
          {item.scores.map((score, i) => score && <p key={i}>{record.plan.rounds[item.round - 1][i].name} ・ {score}</p>)}
          {item.notes.map((note, i) => note && <p key={i}>{noteNames[i]} {note}</p>)}
        </article>)}
      </details>}
    </>}
    {direct && history.length > 0 && <details className="guide-history">
      <summary>メニューなしの振り返り {history.length}件</summary>
      {history.map((item, i) => <article key={i} className="guide-item">
        <strong>{item.date} ・ {item.course} {item.group}</strong>
        <p>{item.status} ・ {item.level}</p>
        {item.notes.map((note, index) => note && <p key={index}>{noteNames[index]} {note}</p>)}
      </article>)}
    </details>}
  </section>;
}

function Review({ record, round, onSaved, onLock, onNext }: {
  record?: SavedPlan; round?: number; onSaved: (value: ReviewValue) => void;
  onLock: (locked: boolean) => void; onNext?: () => void;
}) {
  const plan = record?.plan;
  const [today] = useState(() => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10));
  const [saved, setSaved] = useState<ReviewValue>();
  const [receipt, setReceipt] = useState<Saved>();
  const [cancelled, setCancelled] = useState(false);
  const [remaining, setRemaining] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const key = useRef("");
  const pending = useRef(false);
  const [notAttempted, setNotAttempted] = useState(false);

  useEffect(() => {
    if (!receipt?.published || cancelled) return;
    const until = Date.now() + receipt.remaining;
    const timer = setInterval(() => {
      const seconds = Math.max(0, Math.ceil((until - Date.now()) / 1000));
      setRemaining(seconds);
      if (!seconds) clearInterval(timer);
    }, 250);
    return () => clearInterval(timer);
  }, [receipt, cancelled]);

  async function save(value: ReviewValue) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    onLock(true);
    setError("");
    const retry = Boolean(key.current) && !notAttempted;
    try {
      setNotAttempted(false);
      key.current ||= crypto.randomUUID();
      const result = await send<Saved>(record ? "save-reflection" : "save-direct-reflection", {
        ...value,
        ...(record ? { id: record.id, course: record.plan.course, month: record.plan.month, group: record.plan.group } : {}),
        key: key.current, retry, retryPublication: receipt?.published === false && receipt.retryPublication,
      });
      if (!saved) {
        onSaved(value);
        setSaved(value);
      }
      setReceipt(result);
      onLock(false);
      if (result.published) setRemaining(Math.ceil(result.remaining / 1000));
    } catch (error) {
      const canRetry = error instanceof RateLimited && !saved && !retry;
      setNotAttempted(canRetry);
      onLock(false);
      setError(key.current && !canRetry ? "保存状況を確認できません。同じ内容で再度押してください。" : errorText(error));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  async function cancel() {
    if (pending.current || !receipt?.published) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      await send("cancel", { key: key.current, undo: receipt.undo });
      setCancelled(true);
      setRemaining(0);
    } catch (error) { setError(errorText(error)); }
    finally { pending.current = false; setBusy(false); }
  }

  if (saved && receipt) return <div className="guide-success">
    <strong role="status">{cancelled ? "新着への共有を取り消しました。クラスの記録は残ります。" :
      receipt.published ? "振り返りを保存し、匿名で新着に共有しました。" : "記録は保存済みです。新着への共有を確認できません。"}</strong>
    <div className="guide-actions">
      {!receipt.published && <button type="button" disabled={busy} onClick={() => save(saved)}>{receipt.retryPublication ? "共有を再試行" : "共有状況を確認"}</button>}
      {receipt.published && !cancelled && remaining > 0 && <button type="button" disabled={busy} onClick={cancel}>
        共有を取り消す（残り{remaining}秒）
      </button>}
      <Link href="/#latest">新着を見る</Link>
      {onNext && receipt.published && <button type="button" disabled={busy} onClick={onNext}>続けて記録する</button>}
    </div>
    {error && <p role="alert">{error}</p>}
  </div>;

  return <form onChange={() => { key.current = ""; setError(""); onLock(false); }} onSubmit={event => {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const common = {
      status: String(fields.get("status")), level: String(fields.get("level")), notes: fields.getAll("note").map(String),
    };
    void save(record && round ? { ...common, round, scores: fields.getAll("score").map(String) } : {
      ...common, format: "direct-v1", course: String(fields.get("course")) as DirectFeedback["course"],
      date: String(fields.get("date")), group: String(fields.get("group")).trim(),
    });
  }}>
    {plan && <h2>{plan.course} ・ {plan.group} ・ {plan.month} ・ 第{round}回</h2>}
    <p className="guide-notice">評価とすべてのメモを匿名でスタッフ全員に共有します。氏名や個人を特定できる情報は書かないでください。</p>
    <fieldset disabled={busy}>
      {!plan && <>
        <div className="guide-fields">
          <label>コース<select name="course" required>
            {reflectionCourses.map(course => <option key={course}>{course}</option>)}
          </select></label>
          <label>実施日<input type="date" name="date" required defaultValue={today} max={today} min="2000-01-01" /></label>
          <label>クラス名（任意）<input name="group" placeholder="例：水曜 16時" maxLength={40} /></label>
        </div>
        <small>初級〜上級は、クラス名を入れると同じクラスの翌月案に活用できます。</small>
      </>}
      <div className="guide-fields">
        <label>実施状況<select name="status" required><option value="">選択してください</option>
          {results.map(result => <option key={result}>{result}</option>)}
        </select></label>
        <label>全体の難易度<select name="level" required><option value="">選択してください</option>
          {levels.map(level => <option key={level}>{level}</option>)}
        </select></label>
      </div>
      {plan && round && <h3>練習ごとの評価</h3>}
      {plan && round && plan.rounds[round - 1].map((item, index) => <label key={index} className="guide-score">
        {item.name} ・ {item.minutes}分
        <select name="score"><option value="">未評価</option>
          {levels.map(level => <option key={level}>{level}</option>)}
        </select>
      </label>)}
      {noteNames.map(note => <label key={note}>{note}<textarea name="note" maxLength={600} /></label>)}
    </fieldset>
    <small>翌月案の作成時に、評価とメモから読み取った傾向を外部AIに送ります。新着への共有は60秒以内に取り消せます。</small>
    <button className="guide-primary" disabled={busy}>{busy ? "保存中…" :
      error && !notAttempted ? "保存状況を確認" : "振り返りを保存して共有"}</button>
    {error && <p role="alert">{error}</p>}
  </form>;
}
