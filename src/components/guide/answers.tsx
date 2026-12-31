"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { restoreAnswers } from "../manual-anchor-behavior";
import { SearchResultLink } from "../search-result-link";
import type { Answer } from "@/src/lib/guide/ai";
import { consultation, safePassage } from "@/src/lib/guide/search";
import { send } from "./client";

export function Answers({ query }: { query: string }) {
  const running = useRef(false);
  const [answers, setAnswers] = useState<Answer[]>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const ask = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError(false);
    setAnswers(undefined);
    try {
      setAnswers((await send<{ answers: Answer[] }>("search", { query })).answers);
    } catch {
      setError(true);
    } finally {
      running.current = false;
      setBusy(false);
    }
  }, [query]);
  useEffect(() => {
    const restored = restoreAnswers(query);
    if (restored) {
      queueMicrotask(() => setAnswers(restored));
      return;
    }
    try {
      if (sessionStorage.getItem("hamasui:search") !== query) return;
      sessionStorage.removeItem("hamasui:search");
      if (consultation(query) && safePassage(query)) queueMicrotask(() => void ask());
    } catch {
      // The manual search still works when browser storage is disabled.
    }
  }, [query, ask]);
  if (!safePassage(query)) return null;
  return <section className="guide-panel" aria-label="AIの回答">
    <button type="button" disabled={busy} onClick={ask}>{busy ? "出典を確認中…" : "AIに聞く"}</button>
    {error && <p role="status">AIの回答を表示できません。上の検索結果をご覧ください。</p>}
    {answers && <div aria-live="polite">
      {[true, false].map(official => {
        const group = answers.filter(answer => answer.source.official === official);
        return <section key={String(official)}>
          <h3>{official ? "公式マニュアル" : "スタッフの実践例"}</h3>
          {!group.length && <p>{official ? "公式の根拠は見つかりませんでした。" : "該当する実践例はありません。"}</p>}
          {group.map(({ text, source }, index) =>
            <p key={index}>{text} <SearchResultLink href={source.href} answers={answers}>出典を見る {source.label}</SearchResultLink></p>)}
        </section>;
      })}
    </div>}
  </section>;
}
