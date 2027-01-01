import { StaffRequest } from "@/src/components/guide/staff-request";

import { feedbackAvailable } from "@/src/lib/guide/staff-feedback";

export const dynamic = "force-dynamic";
export const metadata = { title: "要望を送る" };

export default function RequestPage() {
  return <div className="page-container standard-page">
    <header className="standard-page__header"><h1>要望を送る</h1></header>
    <StaffRequest available={feedbackAvailable()} />
  </div>;
}
