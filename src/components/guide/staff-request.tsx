"use client";

import { StaffSubmission } from "./staff-submission";

export function StaffRequest({ available }: { available: boolean }) {
  return <section className="guide-panel staff-request">
    <p>管理者だけが読みます。氏名など個人が分かる情報は書かないでください。</p>
    <p>緊急の場合は、すぐに責任者に連絡してください。</p>
    <StaffSubmission action="request" available={available}>
      <label>要望（必須）
        <textarea name="body" required maxLength={1200} autoComplete="off" />
      </label>
    </StaffSubmission>
  </section>;
}
