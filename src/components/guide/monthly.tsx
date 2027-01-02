"use client";

import { ManualLink as Link } from "@/src/components/manual-link";
import { useEffect, useRef, useState } from "react";
import { choices, courses, reviewMinutes, planLabel, roundDate, type Course } from "@/src/lib/guide/menu-labels";
import type { Plan, Proposal, Settings, SavedPlan } from "@/src/lib/guide/menu";
import { dateLabel, nextOpenDay, schedule, todayJst } from "@/src/lib/guide/calendar";
import { DateFields } from "./date-fields";
import { ClassName } from "./class-name";
import { send, errorText, RateLimited } from "./client";
import { Composer } from "./composer";
import { useUnsavedChanges } from "./unsaved-changes";

function LessonTimeline({ minutes }: { minutes: number[] }) {
  return <div className="lesson-timeline" aria-hidden="true">
    {minutes.map((duration, index) => (
      <span key={index} style={{ flexGrow: duration }} />
    ))}
  </div>;
}

type Draft = { plan: Plan; signature?: string };
type DraftResult = { draft: Draft; linksOnly?: boolean; adjusted?: Draft; proposal?: Proposal; trendError?: boolean };
type Change = { round: number; index: number; condition: string; candidate?: Draft };

type MonthlyOptions = {
  classNames: string[];
  focusOptions: typeof import("@/src/lib/guide/menu").focusOptions;
  situationOptions: typeof import("@/src/lib/guide/menu").situationOptions;
  distance: typeof import("@/src/lib/guide/menu").distance;
  defaults: Record<Course, ReturnType<typeof import("@/src/lib/guide/menu").defaults>>;
  safety: Record<string, ReturnType<typeof import("@/src/lib/guide/menu").practiceSafety>>;
  situationalHints: { label: string; hint: string; query: string }[];
};

export function Monthly({ course, idea, recordsEnabled, optionsData }: {
  course: Course; idea?: string; recordsEnabled: boolean; optionsData: MonthlyOptions;
}) {
  const { classNames, focusOptions, situationOptions, defaults, distance, situationalHints } = optionsData;
  const [records, setRecords] = useState<SavedPlan[]>([]);
  const [date, setDate] = useState(() => nextOpenDay(todayJst()));
  const [dateEdited, setDateEdited] = useState(false);
  const [peopleEdited, setPeopleEdited] = useState(false);
  const [options, setOptions] = useState<Settings>({
    course, ...defaults[course], group: "", focus: "", month: date.slice(0, 7), date,
  });
  const [focus, setFocus] = useState("");
  const [customFocus, setCustomFocus] = useState("");
  const [variant, setVariant] = useState(0);
  const [drafts, setDrafts] = useState<DraftResult>();
  const [current, setCurrent] = useState<Draft>();
  const [change, setChange] = useState<Change>();
  const [saved, setSaved] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const resultRef = useRef<HTMLElement>(null);
  const savedRef = useRef<HTMLDivElement>(null);
  const key = useRef("");
  const running = useRef(false);
  const [dirty, setDirty] = useState(false);
  const [situations, setSituations] = useState<string[]>([]);
  useUnsavedChanges(recordsEnabled && dirty);

  useEffect(() => {
    if (!recordsEnabled) return;
    let active = true;
    send<{ plans: SavedPlan[] }>("plans").then(result => {
      if (active) setRecords(result.plans);
    }).catch(error => { if (active) setError(errorText(error)); });
    return () => { active = false; };
  }, [recordsEnabled]);

  useEffect(() => {
    if (current && resultRef.current) {
      resultRef.current.focus({ preventScroll: true });
      resultRef.current.scrollIntoView({ block: "start", behavior: "instant" });
    }
  }, [current]);

  useEffect(() => {
    if (saved && current?.signature) savedRef.current?.focus();
  }, [saved, current]);

  function edit(update: Partial<Settings>) {
    setDirty(true);
    setOptions({ ...options, ...update });
    setVariant(0);
    setDrafts(undefined);
    setCurrent(undefined);
    setChange(undefined);
    setSaved("");
    setError("");
    key.current = "";
  }

  function select(draft: Draft) {
    setDirty(!!draft.signature);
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

  async function generate(next: number) {
    await run(async () => {
      const { course, month, date, minutes, count, people, focus } = options;
      const answer = recordsEnabled
        ? await send<DraftResult>("draft", { ...options, idea, variant: next })
        : await send<{ plan: Plan; linksOnly: boolean }>("preview", { course, month, date, minutes, count, people, focus, variant: next })
          .then(({ plan, linksOnly }) => ({ draft: { plan }, linksOnly }));
      setVariant(next);
      setDrafts(answer);
      select(answer.draft);
    });
  }

  const plan = current?.plan;
  const articleLink = recordsEnabled ? {} : { target: "_blank", rel: "noopener noreferrer" };
  const calendar = schedule(date, options.count, options.group.trim(), classNames);
  return <>
    <section className="guide-panel">
      {!!records.length && <details className="guide-history">
        <summary>保存したメニュー例を開く</summary>
        {records.map(({ id, plan }, index) => <button type="button" key={id} disabled={busy} onClick={() => {
          const draft = { plan, signature: "" };
          select(draft);
          setDrafts({ draft });
          setSaved(id);
        }}>{planLabel(plan)} <span className="guide-version">版{records.length - index}</span></button>)}
      </details>}
      {idea && <p><Link href={"/ideas?topic=" + encodeURIComponent(idea)}>選んだアイデアを確認</Link> ・ 公式の練習に合う場合に案へ取り入れます。</p>}
      <form className="menu-form" onSubmit={event => {
        event.preventDefault();
        if (calendar.error) return;
        void generate(0);
      }}>
        <fieldset disabled={busy}>
          <legend className="sr-only">レッスンの条件</legend>
          <fieldset className="guide-options">
            <legend>作成する回数</legend>
            {[4, 1].map(count => <label key={count}>
              <input type="radio" name="count" checked={options.count === count} onChange={() => edit({ count })} />
              {count}回分
            </label>)}
          </fieldset>
          <div className="guide-fields">
            <label>コース<select value={options.course} onChange={event => {
              const course = event.target.value as Course;
              setFocus("");
              edit({ course, people: peopleEdited ? options.people : defaults[course].people, focus: "" });
            }}>{courses.map(course => <option key={course}>{course}</option>)}</select></label>
            {recordsEnabled && <ClassName classNames={classNames} onChange={group => {
              const next = !dateEdited && classNames.includes(group) ? nextOpenDay(todayJst(), group, classNames) : date;
              setDate(next);
              edit({ group, date: next, month: next.slice(0, 7) });
            }} />}
          </div>
          <DateFields label={options.count === 1 ? "日付" : "初回の日付"} date={date} error={calendar.error} onChange={value => {
            setDateEdited(true);
            setDate(value);
            edit({ date: value, month: value.slice(0, 7) });
          }} />
          {options.count === 4 && !calendar.error && <div className="guide-schedule">
            <h3>4回分の日程</h3>
            <ol>{calendar.dates.map((value, i) => <li key={value}>第{i + 1}回 <strong>{dateLabel(value)}</strong></li>)}</ol>
            {calendar.skipped.map(({ date, reason }) => <p key={date}>{dateLabel(date)}は{reason}のためお休みです。</p>)}
          </div>}
          <div className="guide-fields menu-conditions">
            <label>人数<input type="number" required min={1} max={100} value={options.people || ""} onChange={event => {
              setPeopleEdited(true);
              edit({ people: Number(event.target.value) });
            }} /></label>
            <label>全体の時間（分）<input type="number" required min={10} max={180} value={options.minutes || ""}
              onChange={event => edit({ minutes: Number(event.target.value) })} /></label>
            <label>子どもの様子・重点<select value={focus} onChange={event => {
              setFocus(event.target.value);
              edit({ focus: event.target.value === "その他" ? customFocus : event.target.value });
            }}>
              <option value="">おまかせ</option>
              {focusOptions[options.course].map(item => <option key={item}>{item}</option>)}
              {situationOptions[options.course].map(item => <option key={item}>{item}</option>)}
              {recordsEnabled && <option>その他</option>}
            </select></label>
            {recordsEnabled && focus === "その他" && <label>様子や重点を入力<input placeholder={"例：" + situationOptions.中級[0]} value={customFocus} required maxLength={80} pattern=".*\S.*" onChange={event => {
              setCustomFocus(event.target.value);
              edit({ focus: event.target.value });
            }} /></label>}
          </div>
        </fieldset>
        <details className="guide-history">
          <summary>子どもの様子に合わせた工夫（任意）</summary>
          <fieldset className="guide-options">
            <legend>当てはまる様子を選ぶと、指導のヒントを表示します。</legend>
            {situationalHints.map(({ label, hint, query }) => <div key={label}>
              <label><input type="checkbox" checked={situations.includes(label)} onChange={event => {
                setSituations(event.target.checked ? [...situations, label] : situations.filter(item => item !== label));
              }} />{label}</label>
              {situations.includes(label) && <p>{hint} <Link href={"/search?q=" + encodeURIComponent(query)}>公式の指導を確認</Link></p>}
            </div>)}
          </fieldset>
        </details>
        {options.minutes === 50 && <div className="lesson-preview">
          <LessonTimeline minutes={[5, 35, 8, 2]} />
          <p>全体挨拶・シャワー・準備5分、レッスン35分、遊び・片付け8分、挨拶2分</p>
        </div>}
        {options.minutes === 50 && <p>合計距離の目安は約{distance[options.course]}m。子どもの様子に合わせて調整してください。</p>}
        {recordsEnabled && <small>クラス名を選ぶと、前月の振り返りを活用できます。保存にはクラス名が必要です。</small>}
        <button className="guide-primary" disabled={busy || !!calendar.error}>{busy ? "確認中…" : "メニュー例を作る"}</button>
        {error && !current && <p role="alert">{error}</p>}
      </form>
      {recordsEnabled && <Composer target="monthly" />}
    </section>
    {drafts && current && plan && <section className="guide-panel menu-result" ref={resultRef} tabIndex={-1}>
      <h2>{planLabel(plan).split(" ・ ").map((part, index) => (
        <span key={index}>{index > 0 && " ・ "}{part}</span>
      ))}</h2>
      <p>{plan.people}人 ・ 各回{plan.minutes}分</p>
      {plan.rounds[0].length === 7 && <>
        {plan.minutes === 50 && <p>合計距離の目安は約{distance[plan.course]}m。子どもの様子に合わせて調整してください。</p>}
        <p>{plan.people === 1 ? "一人ずつ動きを確認し、休憩を取りながら進めます。" :
          plan.people <= 4 ? "一人ずつ動きを見て、試した直後に声をかけます。" :
          "全員を見守れる範囲で、" + Math.ceil(plan.people / 2) + "人と" + Math.floor(plan.people / 2) + "人の2組に分け、待つ組の位置も確認します。"}</p>
      </>}
      <p>種目名から公式記事を開けます。{drafts.linksOnly && "現在は標準の練習例を表示しています。"}</p>
      {drafts.trendError && <p>前月の分析を利用できません。通常案を表示しています。</p>}
      {drafts.proposal && drafts.adjusted && <aside className="guide-notice">
        <h3>前月の振り返りから</h3>
        <p>{drafts.proposal.reason}</p>
        <p>{drafts.proposal.change}</p>
        <div className="guide-actions">
          <button type="button" disabled={busy} onClick={() => select(drafts.adjusted!)}>反映する</button>
          <button type="button" disabled={busy} onClick={() => select(drafts.draft)}>通常案に戻す</button>
        </div>
      </aside>}
      {recordsEnabled && <p>{plan.reason ? "前月の提案を反映中" : "通常案"}</p>}
      {!saved && <button type="button" className="guide-secondary" disabled={busy} onClick={() => generate(variant + 1)}>
        {busy ? "確認中…" : "別の案を見る"}
      </button>}
      {error && !change && <p role="alert">{error}</p>}
      {plan.rounds.map((row, i) => {
        const emphasis = row.find(item => item.focus);
        const lastExercise = row.some(item => item.name === "自由泳ぎ") ? 4 : 3;
        return <section className="guide-round" key={i}>
          <div className="section-heading">
            <h3>{plan.count === 1 ? "練習内容" : "第" + (i + 1) + "回"}
              {roundDate(plan, i) && " ・ " + dateLabel(roundDate(plan, i)!)} ・ {plan.minutes}分
              <span className="round-focus">重点 {emphasis?.focusLabel ?? emphasis?.name}</span>
            </h3>
            {recordsEnabled && (saved ? <Link href={"/reflection?plan=" + saved + (plan.count === 1 ? "" : "&round=" + (i + 1))}>{plan.count === 1 ? "振り返る" : "この回を振り返る"}</Link> :
              <small>保存後に振り返れます</small>)}
          </div>
          <LessonTimeline minutes={row.map(item => item.minutes)} />
          <ol>{row.map((exercise, j) => {
            const safety = optionsData.safety[exercise.name];
            const alternative = exercise.alternative ?? (safety && safety.alternative + "に替えます。");
            const review = exercise.review && reviewMinutes(exercise.minutes);
            const voice = exercise.focus && !review && !alternative &&
              !plan.rounds.slice(0, i).some(row => row.some(item => item.focus && item.href === exercise.href)) &&
              exercise.guidance?.find(hint => hint.label === "声かけ" && hint.text.length <= 40);
            return <li key={j} className={exercise.focus ? "guide-focus" : undefined}>
              <b>{exercise.minutes}分</b>
              <div>{exercise.href ? <Link href={exercise.href + (exercise.practiceAnchor ? "#" + exercise.practiceAnchor : "")} {...articleLink}>{exercise.name}</Link> : exercise.name}
                {exercise.focus && <small> ・ 重点</small>}
                {review && <p><strong>復習 {review}分</strong> {exercise.review}</p>}
                {(exercise.practice || exercise.note) && <p>
                  {review && <strong>発展 {exercise.minutes - review}分 </strong>}
                  {exercise.practice}{exercise.practice && exercise.note && " "}{exercise.note}
                </p>}
                {alternative && <p className="practice-alternative">難しいときは、{alternative}</p>}
                {voice && <p>声かけ {voice.text}</p>}
                {exercise.idea && <p><Link href={"/ideas?topic=" + exercise.idea}>スタッフの工夫を開く</Link></p>}
              </div>
              {recordsEnabled && current.signature && j >= 1 && j <= lastExercise && exercise.name !== "自由泳ぎ" && !exercise.name.startsWith("十二泳法") && !safety && <button type="button" disabled={busy} onClick={() => {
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
            </li>;
          })}</ol>
        </section>;
      })}
      {recordsEnabled && !plan.group && <p>クラス名を入力し、案を作り直すと保存できます。</p>}
      {recordsEnabled && (saved ? <div className="guide-success" role="status" ref={savedRef} tabIndex={-1}>
        <strong>{current.signature ? "メニュー例を保存しました。" : "保存済みのメニュー例です。"}</strong>
        {plan.count === 1 && <Link href={"/reflection?plan=" + saved}>振り返りを入力する</Link>}
      </div> :
        <button className="guide-primary" disabled={!plan.group || busy} type="button" onClick={() => run(async () => {
          const retry = Boolean(key.current);
          key.current ||= crypto.randomUUID();
          const { id } = await send<{ id: string }>("save", { ...current, key: key.current, retry });
          setSaved(id);
          setDirty(false);
          setRecords(items => [{ id, plan, feedback: [] }, ...items.filter(item => item.id !== id)]);
        })}>メニュー例を保存</button>)}
    </section>}
  </>;
}
