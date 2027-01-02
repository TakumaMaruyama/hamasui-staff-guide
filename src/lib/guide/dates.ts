import { BadInput } from "./records";

export const classNames = [
  "月曜18時", "火曜15時", "火曜18時", "水曜15時", "水曜18時",
  "金曜18時", "土曜15時", "土曜17時", "日曜17時",
];
export { todayJst, validDate, dateLabel } from "./calendar";
import { dateError as checkDate, nextOpenDay as findOpenDay, schedule as makeSchedule, todayJst, validDate } from "./calendar";

export function dateError(date: string, group = "") {
  return checkDate(date, group, classNames);
}

export function nextOpenDay(today: string, group = "") {
  return findOpenDay(today, group, classNames);
}

export function schedule(first: string, count: number, group: string) {
  return makeSchedule(first, count, group, classNames);
}

export function checkActualDate(date: unknown) {
  if (!validDate(date) || date > todayJst() || dateError(date)) throw new BadInput();
  return date;
}
