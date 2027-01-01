"use client";

import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { useUnsavedChanges } from "./unsaved-changes";

export async function sendFeedback(input: Record<string, unknown>) {
  const response = await fetch("/api/staff-feedback", {
    method: "POST", cache: "no-store", headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input), signal: AbortSignal.timeout(45_000),
  });
  const result = await response.json();
  if (!response.ok) {
    if (result.retryable === true) return { error: result.error };
    throw new Error();
  }
  return result;
}

export function StaffSubmission({ action, available, children, onSaved }: {
  action: "share" | "request";
  available: boolean;
  children: ReactNode;
  onSaved?: () => void;
}) {
  const [stage, setStage] = useState<"edit" | "confirm" | "checking" | "uncertain" | "saved">("edit");
  const [message, setMessage] = useState("");
  const [dirty, setDirty] = useState(false);
  const pending = useRef(false);
  const submission = useRef<Record<string, unknown> | null>(null);
  const share = action === "share";
  useUnsavedChanges(dirty);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current || !available) return;
    const form = event.currentTarget;
    if (stage === "edit") {
      const data = Object.fromEntries(new FormData(form));
      const required = share ? data.observation : data.body;
      if (typeof required !== "string" || !required.trim()) {
        setMessage("本文を入力してください。");
        return;
      }
      submission.current = { ...data, action, key: crypto.randomUUID() };
      setMessage("");
      setStage("confirm");
      return;
    }
    if (!submission.current || stage === "saved") return;
    pending.current = true;
    setStage("checking");
    setMessage("");
    try {
      const result = await sendFeedback({ ...submission.current, retry: stage === "uncertain" });
      if (result.ok !== true) {
        if (stage === "uncertain" || !result.error) throw new Error();
        setMessage(result.error);
        setStage("edit");
        return;
      }
      form.reset();
      submission.current = null;
      setDirty(false);
      setStage("saved");
      onSaved?.();
    } catch {
      setStage("uncertain");
      setMessage("送信結果が分かりません。新しく送り直さず、同じ内容で再確認してください。確認できない場合は管理者にご相談ください。");
    } finally {
      pending.current = false;
    }
  }

  if (stage === "saved") return <div className="guide-success">
    <strong role="status">{share ? "スタッフ全員に共有しました。" : "管理者に要望を送りました。"}</strong>
    <button type="button" onClick={() => setStage("edit")}>{share ? "別の振り返りを書く" : "別の要望を書く"}</button>
  </div>;

  return <form onSubmit={submit} onChange={() => { setDirty(true); setMessage(""); }}>
    {!available && <p className="guide-notice">現在準備中です。入力・送信はできません。</p>}
    <fieldset disabled={!available || stage !== "edit"}>{children}</fieldset>
    {stage === "confirm" && <p role="status" className="guide-notice">
      {share ? "この内容をスタッフ全員に共有しますか？" : "この内容を管理者だけに送りますか？"}
    </p>}
    {message && <p role="alert">{message}</p>}
    <button type="submit" className="guide-primary" disabled={!available || stage === "checking"}>
      {stage === "checking" ? "確認中…" : stage === "uncertain" ? "送信結果を再確認" :
        stage === "confirm" ? (share ? "全員に共有する" : "管理者に送信する") :
          share ? "振り返りを共有" : "管理者に送る"}
    </button>
    {stage === "confirm" && <button type="button" onClick={() => setStage("edit")}>内容を修正する</button>}
  </form>;
}
