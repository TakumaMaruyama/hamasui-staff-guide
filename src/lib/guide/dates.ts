import { BadInput } from "./records";

export const classNames = [
  "月曜18時", "火曜15時", "火曜18時", "水曜15時", "水曜18時",
  "金曜18時", "土曜15時", "土曜17時", "日曜17時",
];
const weekdays = "日月火水木金土";

export function todayJst() {
  return new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
}

export function validDate(date: unknown): date is string {
  return typeof date === "string" && /^20\d\d-\d\d-\d\d$/.test(date)
    && Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0, 10) === date;
}

export function dateLabel(date: string) {
  const [year, month, day] = date.split("-");
  return year + "年" + Number(month) + "月" + Number(day) + "日（" + weekdays[new Date(date).getUTCDay()] + "）";
}

function closure(date: string) {
  if (new Date(date).getUTCDay() === 4) return "木曜休館";
  const month = Number(date.slice(5, 7));
  const day = Number(date.slice(8));
  if (month === 1 && day <= 3) return "年始休館";
  if (month !== 1 && day >= 29) return "月末休館";
  return "";
}

export function dateError(date: string, group = "") {
  if (!validDate(date)) return "年・月・日を確認してください。";
  const reason = closure(date);
  if (reason) return reason + "です。営業日を選んでください。";
  if (classNames.includes(group) && weekdays[new Date(date).getUTCDay()] !== group[0]) {
    return group.slice(0, 2) + "の営業日を選んでください。";
  }
  return "";
}

function advance(date: string, days: number) {
  const next = new Date(date);
  next.setUTCDate(next.getUTCDate() + days);
  return next.toISOString().slice(0, 10);
}

export function nextOpenDay(today: string, group = "") {
  let date = today;
  while (validDate(date) && dateError(date, group)) date = advance(date, 1);
  return validDate(date) ? date : "";
}

export function schedule(first: string, count: number, group: string) {
  const dates: string[] = [];
  const skipped: { date: string; reason: string }[] = [];
  let error = dateError(first, group);
  if (error || (count !== 1 && count !== 4)) return { dates, skipped, error: error || "回数を選んでください。" };
  for (let date = first; dates.length < count; date = advance(date, 7)) {
    if (!validDate(date)) {
      error = "日程が2099年を超えます。初回の日付を変更してください。";
      break;
    }
    const reason = closure(date);
    if (reason) skipped.push({ date, reason });
    else dates.push(date);
  }
  return { dates, skipped, error };
}

export function checkActualDate(date: unknown) {
  if (!validDate(date) || date > todayJst() || dateError(date)) throw new BadInput();
  return date;
}
