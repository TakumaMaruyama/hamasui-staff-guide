import type { Plan, Settings } from "./menu";
import { dateLabel } from "./calendar";

export const courses = ["初級", "中級", "上級"] as const;
export type Course = typeof courses[number];
export const choices = ["簡単に", "難しく", "別の練習", "遊びを加える", "用具なし"] as const;
export const levels = ["簡単", "ちょうどよい", "難しい"] as const;
export const results = ["実施", "一部実施", "未実施"] as const;
export const reflectionCourses = [...courses, "チャレンジ"] as const;
export const noteNames = ["気づいたこと", "うまくいった工夫", "次の担当者へのメモ"];
export function roundDate(plan: Plan, index: number) {
  return plan.dates?.[index] ?? (plan.count === 1 ? plan.date : undefined);
}

export function planLabel(plan: Settings) {
  const [year, month] = plan.month.split("-");
  const period = plan.date ? (plan.count === 4 ? "初回 " : "") + dateLabel(plan.date) : year + "年" + Number(month) + "月";
  return [period, plan.count + "回分", plan.course, plan.group].filter(Boolean).join(" ・ ");
}

export function reviewMinutes(minutes: number) {
  return Math.min(2, Math.floor(minutes / 2));
}
