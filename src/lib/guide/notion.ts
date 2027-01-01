import { Client, isFullPage, type PageObjectResponse } from "@notionhq/client";
import { withNotionRetry } from "@/src/lib/notion/retry";
import { Unavailable, type Destination, type Entry } from "./records";

export interface GuideStore {
  list(source: "public" | "class"): Promise<Entry[]>;
  find(source: Destination, id: string): Promise<Entry | undefined>;
  create(source: Destination, record: Entry): Promise<Entry>;
  cancel(source: "public" | "private", id: string): Promise<void>;
}

const kinds = {
  public: ["投稿", "返信", "改訂", "リアクション"],
  private: ["投稿", "返信"],
  class: ["案", "振り返り"],
};
const states = {
  public: ["公開", "取消", "非表示"],
  private: ["受付", "取消", "非表示"],
  class: ["保存", "非表示"],
};

function decode(source: Destination, page: PageObjectResponse): Entry {
  const props = page.properties;
  const title = props.ID;
  const kind = props.種類;
  const state = props.状態;
  const created = props.受付日時;
  const text = (name: string) => {
    const field = props[name];
    if (field?.type !== "rich_text") throw new Unavailable();
    return field.rich_text.map(item => item.plain_text).join("");
  };
  if (title?.type !== "title" || kind?.type !== "select" || state?.type !== "select" || created?.type !== "date") {
    throw new Unavailable();
  }
  const id = title.title.map(item => item.plain_text).join("");
  const row = {
    id, kind: kind.select?.name, state: state.select?.name, created: created.date?.start,
    parent: text("親ID"), target: text("対象"), body: text("本文"),
  };
  if (!id || !row.kind || !kinds[source].includes(row.kind) || !row.state || !states[source].includes(row.state)
    || !row.created || !Number.isFinite(Date.parse(row.created))) throw new Unavailable();
  return row as Entry;
}

function richText(content: string) {
  return Array.from(content).reduce<string[]>((parts, char) => {
    if (!parts.length || parts[parts.length - 1].length + char.length > 1900) parts.push("");
    parts[parts.length - 1] += char;
    return parts;
  }, []).map(content => ({ text: { content } }));
}

export class NotionGuideStore implements GuideStore {
  private readonly client: Client;
  constructor(token: string, private readonly sources: Record<Destination, string>) {
    this.client = new Client({ auth: token, retry: false, timeoutMs: 10_000 });
  }

  private async query(source: Destination, id?: string, sharedOnly = false) {
    const rows: { record: Entry; pageId: string }[] = [];
    const invalid = new Set<string>();
    let cursor: string | undefined;
    do {
      const page = await withNotionRetry(() => this.client.dataSources.query({
        data_source_id: this.sources[source],
        start_cursor: cursor,
        result_type: "page",
        page_size: 100,
        ...(id ? { filter: { property: "ID", title: { equals: id } } } : {}),
        ...(sharedOnly ? { filter: { property: "対象", rich_text: { equals: "staff-reflection-v1" } } } : {}),
      }), { maxRetries: 1 });
      for (const item of page.results) {
        if (!isFullPage(item)) throw new Unavailable();
        if (item.in_trash || item.is_archived) continue;
        let record: Entry;
        try {
          record = decode(source, item);
        } catch (error) {
          if (!sharedOnly || !(error instanceof Unavailable)) throw error;
          const title = item.properties.ID;
          if (title?.type === "title") invalid.add(title.title.map(part => part.plain_text).join(""));
          continue;
        }
        if (id && record.id !== id) throw new Unavailable();
        rows.push({ record, pageId: item.id });
      }
      if (page.has_more && !page.next_cursor) throw new Unavailable();
      cursor = page.next_cursor ?? undefined;
    } while (cursor);
    const unique = new Map<string, typeof rows[number]>();
    for (const row of rows) {
      const prior = unique.get(row.record.id);
      if (invalid.has(row.record.id)) continue;
      if (!prior) unique.set(row.record.id, row);
      else if (JSON.stringify(prior.record) !== JSON.stringify(sharedOnly || row.record.kind === "リアクション" || row.record.target === "staff-request-v1"
        || row.record.target === "staff-reflection-v1"
        ? { ...row.record, created: prior.record.created } : row.record)) {
        // Conflicting states or payloads cannot be treated as published.
        prior.record.state = "非表示";
      }
    }
    return Array.from(unique.values());
  }

  async sharedReflections() {
    return (await this.query("class", undefined, true)).map(row => row.record);
  }

  async list(source: "public" | "class") {
    return (await this.query(source)).map(row => row.record);
  }

  async find(source: Destination, id: string) {
    return (await this.query(source, id))[0]?.record;
  }

  async create(source: Destination, row: Entry) {
    // A timeout can follow a successful write. Never retry a create blindly.
    const page = await this.client.pages.create({
      parent: { type: "data_source_id", data_source_id: this.sources[source] },
      properties: {
        ID: { title: richText(row.id) },
        種類: { select: { name: row.kind } },
        状態: { select: { name: row.state } },
        親ID: { rich_text: richText(row.parent) },
        対象: { rich_text: richText(row.target) },
        本文: { rich_text: richText(row.body) },
        受付日時: { date: { start: row.created } },
      },
    });
    if (!isFullPage(page)) throw new Unavailable();
    const result = decode(source, page);
    if (result.id !== row.id || result.body !== row.body || result.kind !== row.kind
      || result.state !== row.state || result.target !== row.target || result.parent !== row.parent) throw new Unavailable();
    return result;
  }

  async cancel(source: "public" | "private", id: string) {
    const row = (await this.query(source, id))[0];
    if (!row || row.record.state !== (source === "private" ? "受付" : "公開")) throw new Unavailable();
    const page = await this.client.pages.update({
      page_id: row.pageId, properties: { 状態: { select: { name: "取消" } } },
    });
    if (!isFullPage(page) || decode(source, page).state !== "取消") throw new Unavailable();
  }
}
