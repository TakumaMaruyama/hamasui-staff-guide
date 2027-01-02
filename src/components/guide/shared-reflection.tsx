"use client";

import { useEffect, useState } from "react";
import { noteNames, reflectionCourses } from "@/src/lib/guide/menu-labels";
import { dateLabel } from "@/src/lib/guide/calendar";
import type { SharedNote } from "@/src/lib/guide/staff-feedback";
import { StaffSubmission, sendFeedback } from "./staff-submission";

export function SharedReflection({ today, available }: { today: string; available: boolean }) {
  const [version, setVersion] = useState(0);
  const [notes, setNotes] = useState<SharedNote[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!available) return;
    let active = true;
    sendFeedback({ action: "list" }).then(result => {
      if (!active) return;
      if (!Array.isArray(result.notes)) throw new Error();
      setNotes(result.notes);
      setFailed(false);
    }).catch(() => {
      if (active) {
        setNotes(null);
        setFailed(true);
      }
    });
    return () => { active = false; };
  }, [available, version]);

  return <section className="guide-panel shared-reflection">
    <p>振り返りはガイドに入れるスタッフ全員に共有されます。氏名など個人が分かる情報は書かないでください。</p>
    <StaffSubmission action="share" available={available} onSaved={() => setVersion(value => value + 1)}>
      <div className="guide-fields">
        <label>コース<select name="course" required>
          {reflectionCourses.map(name => <option key={name}>{name}</option>)}
        </select></label>
        <label>実施日<input name="date" type="date" required min="2000-01-01" max={today} defaultValue={today} /></label>
      </div>
      <label>{noteNames[0]}（必須）
        <textarea name="observation" required maxLength={600} autoComplete="off" />
      </label>
      <label>{noteNames[1]}（任意）
        <textarea name="idea" maxLength={600} autoComplete="off" />
      </label>
    </StaffSubmission>
    {available && <section className="guide-item">
      <h2>みんなの振り返り</h2>
      {failed ? <p role="alert">一覧を取得できませんでした。</p> :
        notes === null ? <p role="status">読み込み中…</p> :
          notes.length === 0 ? <p>共有された振り返りはまだありません。</p> : null}
      <button type="button" onClick={() => {
        setFailed(false);
        setNotes(null);
        setVersion(value => value + 1);
      }}>一覧を更新する</button>
      {notes?.map((note, index) => <article className="guide-item" key={index}>
        <h3>{note.course}・{dateLabel(note.date)}</h3>
        <p><strong>{noteNames[0]}</strong><br />{note.observation}</p>
        {note.idea && <p><strong>{noteNames[1]}</strong><br />{note.idea}</p>}
      </article>)}
    </section>}
  </section>;
}
