"use client";

import { useEffect, useRef, useState } from "react";
import { send, errorText, RateLimited } from "./client";
import { useUnsavedChanges } from "./unsaved-changes";

export type Receipt = { remaining: number; undo: string; id?: string };
export function Composer({ target = "", parent, articleTitle, onChange }: {
  target?: string; parent?: string; articleTitle?: string; onChange?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [body, setBody] = useState("");
  const [isPrivate, setPrivate] = useState(false);
  const [receipt, setReceipt] = useState<Receipt>();
  const [remaining, setRemaining] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const key = useRef("");
  const pending = useRef(false);
  useUnsavedChanges(!!body && !receipt);

  useEffect(() => {
    if (!receipt) return;
    const until = Date.now() + receipt.remaining;
    const timer = setInterval(() => {
      const seconds = Math.max(0, Math.ceil((until - Date.now()) / 1000));
      setRemaining(seconds);
      if (!seconds) clearInterval(timer);
    }, 250);
    return () => clearInterval(timer);
  }, [receipt]);

  async function submit(cancel: boolean) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      if (cancel) {
        await send("cancel", { key: key.current, private: isPrivate, undo: receipt?.undo });
        setRemaining(0);
        setReceipt(undefined);
        setOpen(false);
        key.current = "";
        setBody("");
        setError("取り消しました。");
      } else {
        const retry = Boolean(key.current);
        key.current ||= crypto.randomUUID();
        const sent = await send<Receipt>("post", { key: key.current, retry, private: isPrivate, parent, target, body });
        setRemaining(Math.ceil(sent.remaining / 1000));
        setReceipt(sent);
      }
      if (!isPrivate) onChange?.();
    } catch (error) {
      if (!cancel && error instanceof RateLimited) key.current = "";
      setError(!cancel && key.current ? "保存結果が未確認です。同じ内容のまま再度押すと、保存状況を確認できます。" : errorText(error));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  if (receipt) return <div className="guide-success" role="status">
    <strong>{isPrivate ? "匿名で管理者だけに送りました。" : parent ? "試した結果を匿名で報告しました。" : "匿名で新着に投稿しました。"}</strong>
    {remaining > 0 && <button type="button" disabled={busy} className="guide-undo" onClick={() => submit(true)}>取り消す（残り{remaining}秒）</button>}
    {error && <p>{error}</p>}
    {!remaining && <button type="button" onClick={() => {
      setReceipt(undefined); setBody(""); setOpen(false); setPrivate(false); key.current = ""; setError("");
    }}>閉じる</button>}
  </div>;
  return <div className="guide-compose">
    <button type="button" aria-expanded={open} onClick={() => { setOpen(!open); setError(""); }}>
      {parent ? "試した結果を報告" : "アイデア・要望を送る"}
    </button>
    {open && <form onSubmit={event => { event.preventDefault(); void submit(false); }}>
      <fieldset disabled={busy} className="guide-options">
        <legend>送信先</legend>
        <label><input type="radio" name="destination" checked={!isPrivate} onChange={() => { setPrivate(false); key.current = ""; setError(""); }} />スタッフ全員に送る（匿名）</label>
        <label><input type="radio" name="destination" checked={isPrivate} onChange={() => { setPrivate(true); key.current = ""; setError(""); }} />管理者だけに送る（匿名）</label>
      </fieldset>
      {articleTitle && <p className="guide-notice">対象記事 {articleTitle}</p>}
      <label>{parent ? "試した結果や工夫" : "気づいたことや工夫"}
        <textarea value={body} required maxLength={1200} disabled={busy} onChange={event => {
          setBody(event.target.value); key.current = ""; setError("");
        }} />
      </label>
      <small>氏名や個人が特定できる情報は書かないでください。</small>
      <p className="guide-notice">
        <strong>{isPrivate ? "管理者だけが読みます。個別の返信はありません。" : "送信直後にスタッフ全員へ公開されます。"}</strong>
        送信後60秒間はこの画面で取り消せます。
      </p>
      <button className="guide-primary" disabled={busy || !body.trim()}>
        {busy ? "送信中…" : isPrivate ? "管理者だけに送る（匿名）" : "スタッフ全員に送る（匿名）"}
      </button>
    </form>}
    {error && <p role="status">{error}</p>}
  </div>;
}
