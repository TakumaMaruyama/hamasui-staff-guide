"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { levels, noteNames, planLabel, reflectionCourses, roundDate } from "@/src/lib/guide/menu-labels";
import type { SavedPlan, Feedback, DirectFeedback } from "@/src/lib/guide/menu";
import { send, errorText, RateLimited } from "./client";
import type { Receipt } from "./composer";
import { dateError, dateLabel, todayJst } from "@/src/lib/guide/calendar";
import { DateFields } from "./date-fields";
import { ClassName } from "./class-name";
import { useUnsavedChanges } from "./unsaved-changes";
type Saved = { published: false; retryPublication: boolean } | ({ published: true } & Receipt);
type ReviewValue = Feedback | DirectFeedback;
export function Reflection({ initial, round, classNames }: { initial: string; round: number; classNames: string[] }) {
  const [direct, setDirect] = useState(!initial);
  const [history, setHistory] = useState<DirectFeedback[]>([]);
  const [formId, setFormId] = useState(0);
  const [plans, setPlans] = useState<SavedPlan[]>();
  const [id, setId] = useState(initial);
  const [selected, setSelected] = useState(round);
  const [locked, setLocked] = useState(false);
  const [dirty, setDirty] = useState(false);
  useUnsavedChanges(dirty);
  function changeTarget(change: () => void) {
    if (dirty && !window.confirm("入力した振り返りを破棄して切り替えますか？")) return;
    setDirty(false);
    change();
  }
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
  const single = record?.plan.count === 1;
  const activeRound = single ? 1 : selected;
  const exercises = record?.plan.rounds[activeRound - 1];
  return <section className="guide-panel">
    {error && <p role="alert">{error}</p>}
    {(!!plans?.length || !direct) && <div className="guide-actions reflection-mode">
      <button type="button" disabled={locked} aria-pressed={direct} onClick={() => { if (!direct) changeTarget(() => setDirect(true)); }}>メニュー例なしで振り返る</button>
      {!!plans?.length && <button type="button" disabled={locked} aria-pressed={!direct} onClick={() => { if (direct) changeTarget(() => setDirect(false)); }}>保存したメニュー例から選ぶ</button>}
    </div>}
    {direct && <Review classNames={classNames} key={formId} onLock={setLocked} onEdit={() => setDirty(true)} onSaved={value => {
      setDirty(false);
      if ("format" in value) setHistory(items => [value, ...items]);
    }} onNext={() => setFormId(value => value + 1)} />}
    {!direct && !plans && !error && <p>クラスの記録を確認中…</p>}
    {!direct && plans && !plans.length && <p>保存済みのメニュー例がありません。<button type="button" onClick={() => { if (!direct) changeTarget(() => setDirect(true)); }}>メニュー例なしで振り返る</button></p>}
    {!direct && !!plans?.length && <>
      <label>メニュー例を選ぶ<select disabled={locked} value={record?.id ?? ""} onChange={event => changeTarget(() => { setId(event.target.value); setSelected(0); })}>
        <option value="">選択してください</option>
        {plans.map(({ id, plan }, index) => <option key={id} value={id}>
          {planLabel(plan)} ・ 版{plans.length - index}
        </option>)}
      </select></label>
      {record && !exercises && <p className="guide-notice">{planLabel(record.plan)}</p>}
      {record && !single && <label>実施回<select disabled={locked} value={exercises ? selected : 0} onChange={event => changeTarget(() => setSelected(Number(event.target.value)))}>
        <option value={0}>選択してください</option>
        {record.plan.rounds.map((_, index) => <option key={index} value={index + 1}>第{index + 1}回{roundDate(record.plan, index) && " ・ " + dateLabel(roundDate(record.plan, index)!)}</option>)}
      </select></label>}
      {initial && !record && <p>メニュー例を選び直してください。</p>}
      {record && exercises && <Review classNames={classNames} key={id + "-" + activeRound} record={record} round={activeRound} onLock={setLocked} onEdit={() => setDirty(true)} onSaved={value => {
        setDirty(false);
        if ("round" in value) setPlans(plans?.map(item => item.id === record.id ? { ...item, feedback: [...item.feedback, value] } : item));
      }} />}
      {record && <details className="guide-history">
        <summary>この版の振り返り {record.feedback.length}件</summary>
        {record.feedback.map((item, index) => <article key={index} className="guide-item">
          <strong>{item.date && dateLabel(item.date) + " ・ "}{!single && "第" + item.round + "回 ・ "}{item.status && item.status + " ・ "}{item.level}</strong>
          {item.scores.map((score, i) => score && <p key={i}>{record.plan.rounds[item.round - 1][i].name} ・ {score}</p>)}
          {item.notes.map((note, i) => note && <p key={i}>{noteNames[i]} {note}</p>)}
        </article>)}
      </details>}
    </>}
    {direct && history.length > 0 && <details className="guide-history">
      <summary>メニュー例なしの振り返り {history.length}件</summary>
      {history.map((item, i) => <article key={i} className="guide-item">
        <strong>{dateLabel(item.date)} ・ {item.course} {item.group}</strong>
        <p>{item.status && item.status + " ・ "}{item.level}</p>
        {item.notes.map((note, index) => note && <p key={index}>{noteNames[index]} {note}</p>)}
      </article>)}
    </details>}
  </section>;
}

function Review({ classNames, record, round, onSaved, onLock, onEdit, onNext }: {
  classNames: string[]; record?: SavedPlan; round?: number; onSaved: (value: ReviewValue) => void;
  onLock: (locked: boolean) => void; onEdit: () => void; onNext?: () => void;
}) {
  const plan = record?.plan;
  const [today] = useState(todayJst);
  const planned = plan && round ? roundDate(plan, round - 1) : undefined;
  const [date, setDate] = useState(plan ? planned ?? "" : today);
  const dateProblem = dateError(date) || (date > today ? "実施日は今日以前の日付を選んでください。" : "");
  const [saved, setSaved] = useState<ReviewValue>();
  const [receipt, setReceipt] = useState<Saved>();
  const [cancelled, setCancelled] = useState(false);
  const [remaining, setRemaining] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const key = useRef("");
  const pending = useRef(false);
  const successRef = useRef<HTMLDivElement>(null);
  const [notAttempted, setNotAttempted] = useState(false);
  const [observation, setObservation] = useState("");

  useEffect(() => {
    successRef.current?.focus();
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

  if (saved && receipt) return <div className="guide-success" ref={successRef} tabIndex={-1}>
    <strong role="status">{cancelled ? "新着への共有を取り消しました。クラスの記録は残ります。" :
      receipt.published ? "振り返りを保存し、匿名で新着に共有しました。" : "記録は保存済みです。新着への共有を確認できません。"}</strong>
    <div className="guide-actions">
      {!receipt.published && <button type="button" disabled={busy} onClick={() => save(saved)}>{receipt.retryPublication ? "共有を再試行" : "共有状況を確認"}</button>}
      {receipt.published && !cancelled && remaining > 0 && <button type="button" disabled={busy} className="guide-undo" onClick={cancel}>
        共有を取り消す（残り{remaining}秒）
      </button>}
      <Link href="/#latest">新着を見る</Link>
      {onNext && receipt.published && <button type="button" disabled={busy} onClick={onNext}>続けて記録する</button>}
    </div>
    {error && <p role="alert">{error}</p>}
  </div>;

  return <form className="review-form" onChange={() => { key.current = ""; setError(""); onLock(false); onEdit(); }} onSubmit={event => {
    event.preventDefault();
    if (dateProblem || !observation.trim()) return;
    const fields = new FormData(event.currentTarget);
    const common = {
      date, level: String(fields.get("level")), notes: fields.getAll("note").map(String),
    };
    void save(record && round ? { ...common, round, scores: fields.getAll("score").map(String) } : {
      ...common, format: "direct-v1", course: String(fields.get("course")) as DirectFeedback["course"],
      group: String(fields.get("group")).trim(),
    });
  }}>
    {plan && <h2>{plan.course} ・ {plan.group}{plan.count > 1 && " ・ 第" + round + "回"}</h2>}
    <fieldset disabled={busy}>
      {!plan && <>
        <div className="guide-fields">
          <label>コース<select name="course" required>
            {reflectionCourses.map(course => <option key={course}>{course}</option>)}
          </select></label>
          <ClassName classNames={classNames} />
        </div>
        <small>初級〜上級は、クラス名を入れると同じクラスの翌月のメニュー例に活用できます。</small>
      </>}
      {planned && <p className="guide-planned">予定日 {dateLabel(planned)}</p>}
      {plan && !planned && <p className="guide-planned">対象月 {planLabel(plan).split(" ・ ")[0]} ・ 実施日を選んでください。</p>}
      <DateFields label="実施日" date={date} error={dateProblem} onChange={value => {
        setDate(value);
        onEdit();
        setError("");
        key.current = "";
      }} />
      <fieldset className="guide-options">
        <legend>全体の難易度</legend>
        {levels.map(level => <label key={level}>
          <input type="radio" name="level" required value={level} />{level}
        </label>)}
      </fieldset>
      <div className="review-notes">
        <label>{noteNames[0]}（必須）
          <textarea name="note" required value={observation} maxLength={600} onChange={event => setObservation(event.target.value)} />
        </label>
        <label>{noteNames[1]}（任意）<textarea name="note" maxLength={600} /></label>
      </div>
      {plan && round && <details className="guide-history">
        <summary>練習ごとの評価（任意）</summary>
        {plan.rounds[round - 1].map((item, index) => <label key={index} className="guide-score">
          {item.name} ・ {item.minutes}分
          <select name="score"><option value="">未評価</option>
            {levels.map(level => <option key={level}>{level}</option>)}
          </select>
        </label>)}
      </details>}
    </fieldset>
    <p className="guide-notice">
      新着にはコース{plan && plan.count > 1 && "・実施回"}、全体の難易度{plan && "・練習ごとの評価"}、入力したメモを匿名でスタッフ全員に共有します。クラス名と実施日は記録に残ります。氏名や個人を特定できる情報は書かないでください。
    </p>
    <p>共有は60秒以内に取り消せます。取り消してもクラスの記録は残ります。</p>
    <small>翌月のメニュー例作成時に、評価とメモから読み取った傾向を外部AIに送ります。</small>
    <button className="guide-primary" disabled={busy || !!dateProblem || !observation.trim()}>{busy ? "保存中…" :
      error && !notAttempted ? "保存状況を確認" : "振り返りを保存して共有"}</button>
    {error && <p role="alert">{error}</p>}
  </form>;
}
