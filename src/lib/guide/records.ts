export type Destination = "public" | "private" | "class";
export type Entry = {
  id: string;
  kind: "投稿" | "返信" | "改訂" | "リアクション" | "案" | "振り返り";
  state: "公開" | "非表示" | "取消" | "受付" | "保存";
  target: string;
  parent: string;
  body: string;
  created: string;
};
export type Post = Omit<Entry, "state"> & { reactions: number; liked: boolean };
export const undoWindow = 60_000;
export function visible(entries: Entry[]): Entry[] {
  const roots = new Set(entries.filter(row => row.state === "公開" && row.kind === "投稿" && !row.parent).map(row => row.id));
  return entries.filter(row => row.state === "公開" && (
    (row.kind === "投稿" && !row.parent) ||
    (row.kind === "返信" && roots.has(row.parent)) ||
    (row.kind === "改訂" && !row.parent && row.target)
  )).sort((a, b) => Date.parse(b.created) - Date.parse(a.created) || a.id.localeCompare(b.id));
}

export function monthOf(date: string) {
  return new Date(Date.parse(date) + 9 * 3600_000).toISOString().slice(0, 7);
}

export function report(entries: Entry[], since: number, until: number) {
  const rows = visible(entries);
  const topics = new Map<string, { topic: Entry; updates: Entry[] }>();
  for (const entry of rows) {
    const eligible = Date.parse(entry.created) + undoWindow;
    if (entry.kind === "改訂" || eligible <= since || eligible > until) continue;
    const root = entry.parent ? rows.find(row => row.id === entry.parent) : entry;
    if (!root) continue;
    const group = topics.get(root.id) ?? { topic: root, updates: [] };
    group.updates.push(entry);
    topics.set(root.id, group);
  }
  return Array.from(topics.values());
}

export function history(entries: Entry[], month: string) {
  const rows = visible(entries).filter(row => monthOf(row.created) === month);
  return {
    ideas: rows.filter(row => row.kind === "投稿" && row.target !== "reflection"),
    revisions: rows.filter(row => row.kind === "改訂"),
    examples: rows.filter(row => row.kind === "投稿" && row.target === "ideas"),
  };
}

export function validMonth(value: unknown): value is string {
  return typeof value === "string" && /^20\d\d-(0[1-9]|1[0-2])$/.test(value);
}

export function cleanText(value: unknown, length: number, optional = false) {
  if (typeof value !== "string" || value.length > length || Array.from(value).some(char => char.charCodeAt(0) < 32 && !"\n\t\r".includes(char))) {
    throw new BadInput();
  }
  const clean = value.trim();
  if (!optional && !clean) throw new BadInput();
  return clean;
}

export class BadInput extends Error {}
export class Expired extends Error {}
export class Unavailable extends Error {}
