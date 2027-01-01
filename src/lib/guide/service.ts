import { createHmac, timingSafeEqual } from "node:crypto";
import type { GuideStore } from "./notion";
import { directTarget, reflectionText, type DirectFeedback, type Feedback, type Plan } from "./menu";
import { BadInput, cleanText, Expired, Unavailable, undoWindow, visible, type Destination, type Entry, type Post } from "./records";

const noncePattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
export function nonce(value: unknown) {
  if (typeof value !== "string" || !noncePattern.test(value)) throw new BadInput();
  return value;
}

export class NotAttempted extends Error {}
export class RateLimited extends NotAttempted {}

export class GuideService {
  private readonly pending = new Map<string, Promise<Entry>>();
  private readonly uncertain = new Set<string>();
  constructor(readonly store: GuideStore, private readonly secret: string, private readonly now = Date.now) {}

  private digest(...fields: string[]) {
    return createHmac("sha256", this.secret).update(JSON.stringify(fields)).digest("hex");
  }

  signPlan(plan: unknown) {
    return this.digest("plan", JSON.stringify(plan));
  }

  private async save(source: Destination, row: Entry, retry = false) {
    const key = row.id;
    const existing = this.pending.get(key);
    const action = existing ?? this.persist(source, row, retry);
    if (!existing) this.pending.set(key, action);
    try {
      const saved = await action;
      if (saved.kind !== row.kind || saved.body !== row.body || saved.target !== row.target
        || saved.parent !== row.parent || saved.state !== row.state) throw new BadInput();
      return saved;
    } finally {
      if (!existing) this.pending.delete(key);
    }
  }

  private async persist(source: Destination, row: Entry, retry: boolean) {
    let prior: Entry | undefined;
    try {
      prior = await this.store.find(source, row.id);
    } catch (error) {
      // A failed initial lookup is distinct from a create with an unknown outcome.
      if (!retry && !this.uncertain.has(row.id)) throw new NotAttempted();
      throw error;
    }
    if (prior) {
      this.uncertain.delete(row.id);
      return prior;
    }
    if (retry || this.uncertain.has(row.id)) throw new Unavailable("保存を確認できません。同じ内容で再確認してください。");
    try {
      return await this.store.create(source, { ...row, created: new Date(this.now()).toISOString() });
    } catch (error) {
      const status = (error as { status?: number })?.status;
      if (!status || status >= 500) this.uncertain.add(row.id);
      const saved = await this.store.find(source, row.id).catch(lookupError => {
        if (status === 429) throw new RateLimited();
        throw lookupError;
      });
      if (!saved && status === 429) throw new RateLimited();
      if (!saved) throw new Unavailable();
      this.uncertain.delete(row.id);
      return saved;
    }
  }

  async saveStaffFeedback(source: "class" | "private", row: Entry, retry: boolean) {
    await this.save(source, row, retry);
    const saved = await this.store.find(source, row.id);
    if (!saved || saved.kind !== row.kind || saved.body !== row.body || saved.target !== row.target
      || saved.parent !== row.parent || saved.state !== row.state) throw new Unavailable();
  }

  async posts(browser: string): Promise<Post[]> {
    const all = await this.store.list("public");
    const reactions = all.filter(row => row.kind === "リアクション" && row.state === "公開");
    return visible(all).map(item => {
      const likes = reactions.filter(row => row.parent === item.id);
      return {
        id: item.id, kind: item.kind, target: item.target, parent: item.parent, body: item.body, created: item.created,
        reactions: new Set(likes.map(row => row.id)).size,
        liked: !!browser && likes.some(row => row.id === this.digest("like", item.id, browser)),
      };
    });
  }

  async post(data: Record<string, unknown>) {
    if (data.private !== undefined && typeof data.private !== "boolean") throw new BadInput();
    const source = data.private === true ? "private" : "public";
    const parent = cleanText(data.parent ?? "", 128, true);
    const body = cleanText(data.body, 1200);
    let target = cleanText(data.target ?? "", 250, true);
    if (target === "reflection") throw new BadInput();
    if (parent) {
      const root = await this.store.find("public", parent);
      if (!root || root.state !== "公開" || root.kind !== "投稿" || root.parent) throw new BadInput();
      target = root.target;
    }
    const id = this.digest("post", source, nonce(data.key));
    const row = await this.save(source, {
      id, body, target, parent, created: "",
      kind: parent ? "返信" : "投稿", state: source === "private" ? "受付" : "公開",
    }, data.retry === true);
    return this.receipt(source, row, data.key as string);
  }

  private receipt(source: "public" | "private", row: Entry, key: string) {
    const remaining = Math.max(0, Date.parse(row.created) + undoWindow - this.now());
    return {
      ...(source === "public" ? { id: row.id } : {}),
      undo: this.digest("undo", source, row.id, key),
      remaining,
    };
  }

  async saveReflection(key: string, record: { planId: string; plan: Plan; value: Feedback } | { value: DirectFeedback },
    retry: boolean, retryPublication: boolean) {
    const { value } = record;
    const target = "plan" in record
      ? record.plan.course + "/" + record.plan.group + "/" + record.plan.month
      : directTarget(record.value);
    const parent = "plan" in record ? record.planId : "";
    await this.saveClass(key, "振り返り", target, parent, JSON.stringify(value), retry);
    const id = this.digest("post", "public", key);
    try {
      const row = await this.save("public", {
        id, kind: "投稿", state: "公開", parent: "", target: "reflection",
        body: reflectionText(value, "plan" in record ? record.plan : undefined), created: "",
      }, retry && !retryPublication);
      return { published: true, ...this.receipt("public", row, key) };
    } catch (error) {
      if (error instanceof BadInput) throw error;
      return { published: false, retryPublication: error instanceof NotAttempted };
    }
  }

  async cancel(data: Record<string, unknown>) {
    if (data.private !== undefined && typeof data.private !== "boolean") throw new BadInput();
    const source = data.private === true ? "private" : "public";
    const key = nonce(data.key);
    const id = this.digest("post", source, key);
    const expected = this.digest("undo", source, id, key);
    if (typeof data.undo !== "string" || !/^[a-f0-9]{64}$/.test(data.undo)
      || !timingSafeEqual(Buffer.from(data.undo), Buffer.from(expected))) throw new BadInput();
    const row = await this.store.find(source, id);
    if (row?.state === "取消") return;
    if (!row || !["受付", "公開"].includes(row.state) || this.now() >= Date.parse(row.created) + undoWindow) throw new Expired();
    await this.store.cancel(source, id);
  }

  async react(target: unknown, browser: string) {
    const parent = cleanText(target, 128);
    const post = (await this.posts(browser)).find(row => row.id === parent);
    if (!post || post.kind === "改訂") throw new BadInput();
    const id = this.digest("like", parent, nonce(browser));
    await this.save("public", { id, parent, kind: "リアクション", state: "公開", target: "", body: "", created: "" });
  }

  async saveClass(key: unknown, kind: "案" | "振り返り", target: string, parent: string, body: string, retry = false) {
    const id = this.digest("class", nonce(key));
    await this.save("class", { id, kind, target, parent, body, created: "", state: "保存" }, retry);
    return id;
  }
}
