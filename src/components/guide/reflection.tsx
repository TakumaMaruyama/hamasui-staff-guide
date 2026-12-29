"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { levels, results, type SavedPlan, type Feedback } from "@/src/lib/guide/menu";
import { send, errorText, RateLimited } from "./client";
import { Composer } from "./composer";

const noteNames = ["気づいたこと", "うまくいった工夫", "次の担当者へのメモ"];
export function Reflection({ initial, round }: { initial: string; round: number }) {
  const [plans, setPlans] = useState<SavedPlan[]>();
  const [id, setId] = useState(initial);
  const [selected, setSelected] = useState(round);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    send<{ plans: SavedPlan[] }>("plans").then(result => {
      if (active) setPlans(result.plans);
    }).catch(error => { if (active) setError(errorText(error)); });
    return () => { active = false; };
  }, []);
  const record = plans?.find(row => row.id === id);
  const exercises = record?.plan.rounds[selected - 1];
  return <section className="guide-panel">
    {error && <p role="alert">{error}</p>}
    {!plans && !error && <p>クラスの記録を確認中…</p>}
    {plans && !plans.length && <p>保存済みの月間案がありません。<Link href="/monthly">月間メニューを作る</Link></p>}
    {!!plans?.length && <>
      <label>クラスと対象月<select value={record?.id ?? ""} onChange={event => { setId(event.target.value); setSelected(0); }}>
        <option value="">選択してください</option>
        {plans.map(({ id, plan }, index) => <option key={id} value={id}>
          {plan.course} ・ {plan.group} ・ {plan.month} ・ 版 {plans.length - index}
        </option>)}
      </select></label>
      {record && <label>実施回<select value={exercises ? selected : 0} onChange={event => setSelected(Number(event.target.value))}>
        <option value={0}>選択してください</option>
        {record.plan.rounds.map((_, index) => <option key={index} value={index + 1}>第{index + 1}回</option>)}
      </select></label>}
      {initial && !exercises && <p>クラスと実施回を選び直してください。</p>}
      {record && exercises && <Review key={id + "-" + selected} record={record} round={selected} onSaved={value => {
        setPlans(plans?.map(item => item.id === record.id ? { ...item, feedback: [...item.feedback, value] } : item));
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
  </section>;
}

function Review({ record, round, onSaved }: { record: SavedPlan; round: number; onSaved: (value: Feedback) => void }) {
  const { plan } = record;
  const [saved, setSaved] = useState<Feedback>();
  const [share, setShare] = useState(false);
  const [chosen, setChosen] = useState<number[]>([]);
  const [locked, setLocked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const key = useRef("");

  if (saved) return <div className="guide-success">
    <strong role="status">クラスの記録を保存しました。</strong>
    {!share ? <div className="guide-actions">
      <button type="button" disabled={!saved.notes.some(Boolean)} onClick={() => setShare(true)}>みんなにも共有する</button>
      <Link href="/">共有せず終了</Link>
    </div> : <>
      <fieldset disabled={locked}>
        <legend>公開したい文章だけ選んでください</legend>
        {saved.notes.map((note, i) => note && <label key={i}>
          <input type="checkbox" checked={chosen.includes(i)} onChange={event => {
            setChosen(event.target.checked ? [...chosen, i] : chosen.filter(item => item !== i));
          }} />
          {note}
        </label>)}
      </fieldset>
      {chosen.length > 0 && <Composer key={chosen.join("-")} target="ideas" onLock={setLocked} shared={chosen.map(i => saved.notes[i]).join("\n")} />}
      <Link href="/">終了</Link>
    </>}
  </div>;

  return <form onChange={() => { key.current = ""; }} onSubmit={async event => {
    event.preventDefault();
    if (busy) return;
    const fields = new FormData(event.currentTarget);
    const value: Feedback = {
      round, status: String(fields.get("status")), level: String(fields.get("level")),
      scores: fields.getAll("score").map(String), notes: fields.getAll("note").map(String),
    };
    setBusy(true);
    setError("");
    try {
      const retry = Boolean(key.current);
      key.current ||= crypto.randomUUID();
      await send("feedback", { ...value, id: record.id, course: plan.course, month: plan.month, group: plan.group, key: key.current, retry });
      setSaved(value);
      onSaved(value);
    } catch (error) {
      if (error instanceof RateLimited) key.current = "";
      setError(errorText(error));
    }
    finally { setBusy(false); }
  }}>
    <h2>{plan.course} ・ {plan.group} ・ {plan.month} ・ 第{round}回</h2>
    <fieldset disabled={busy}>
      <legend>実施結果</legend>
      <div className="guide-fields">
        <label>実施状況<select name="status" required><option value="">選択してください</option>
          {results.map(result => <option key={result}>{result}</option>)}
        </select></label>
        <label>全体の難易度<select name="level" required><option value="">選択してください</option>
          {levels.map(level => <option key={level}>{level}</option>)}
        </select></label>
      </div>
      <h3>練習ごとの評価</h3>
      {plan.rounds[round - 1].map((item, index) => <label key={index} className="guide-score">
        {item.name} ・ {item.minutes}分
        <select name="score"><option value="">未評価</option>
          {levels.map(level => <option key={level}>{level}</option>)}
        </select>
      </label>)}
      {noteNames.map(note => <label key={note}>{note}<textarea name="note" maxLength={600} /></label>)}
    </fieldset>
    <p className="guide-notice">スタッフ全員がクラスの記録を閲覧できます。同じクラスの翌月案を作る際は、新着に共有しないメモも含めて外部AIで分析します。氏名や個人を特定できる情報は書かないでください。</p>
    <button className="guide-primary" disabled={busy}>{busy ? "保存中…" : "振り返りを保存"}</button>
    {error && <p role="alert">{error}</p>}
  </form>;
}
