import type { ManualBlock, ManualBreadcrumb, ManualLinkToPageBlock, ManualPage, ManualSnapshot } from "@/src/types/manual";
import { ManualSnapshotCache, type CachedManualSnapshot } from "./cache";
import { initialBodyLifetime, readInitialManual } from "./initial-manual";
import { type NotionGateway, NotionSdkGateway, type NotionRecord } from "./gateway";
import { blockFromNotion, blockTitle, createSlug, pageFromBlocks, richTextFromNotion, richTextToPlainText } from "./transform";

const DEFAULT_MAX_DEPTH = 12;
const PAGE_REUSE_MS = 1_500;

function isUnavailable(error: unknown) {
  const status = (error as { status?: number })?.status;
  return status === 401 || status === 403 || status === 404 || status === 410;
}

function sourceParent(page: NotionRecord): string | undefined {
  const parent = page.parent as NotionRecord | undefined;
  if (!parent) return;
  const type = parent.type;
  if (type === "workspace" && parent.workspace === true) return "workspace";
  if (type !== "page_id" && type !== "database_id" && type !== "data_source_id" && type !== "block_id") return;
  const id = parent[type];
  if (typeof id === "string" && id) return type + ":" + id.replaceAll("-", "").toLowerCase();
}

function pageTitle(page: NotionRecord, fallback: string) {
  const properties = page.properties && typeof page.properties === "object" ? (page.properties as NotionRecord) : {};
  for (const property of Object.values(properties)) {
    const source = property && typeof property === "object" ? (property as NotionRecord) : {};
    if (source.type === "title") {
      const title = richTextToPlainText(richTextFromNotion(source.title));
      if (title) return title;
    }
  }
  return fallback;
}

function assertReadable(page: NotionRecord) {
  if (page.in_trash || page.archived || page.is_archived) {
    throw Object.assign(new Error("Manual page unavailable"), { status: 404 });
  }
}

export type NotionManualRepositoryOptions = {
  gateway: NotionGateway;
  rootPageId: string;
  cache?: ManualSnapshotCache;
  maxDepth?: number;
  now?: () => Date;
};

export class NotionManualRepository {
  private readonly gateway: NotionGateway;
  private readonly rootPageId: string;
  private readonly cache: ManualSnapshotCache;
  private readonly maxDepth: number;
  private readonly now: () => Date;
  private readonly unavailablePages = new Set<string>();
  private readonly databasePages = new Map<string, string>();
  private currentPages?: Map<string, ManualPage>;
  private rootRead?: Promise<NotionRecord>;
  private readonly revokedDuringRefresh = new Set<string>();
  private readonly pendingPages = new Map<string, Promise<ManualPage>>();

  constructor({ gateway, rootPageId, cache = new ManualSnapshotCache(), maxDepth = DEFAULT_MAX_DEPTH, now = () => new Date() }: NotionManualRepositoryOptions) {
    this.gateway = gateway;
    this.rootPageId = rootPageId;
    this.cache = cache;
    this.maxDepth = maxDepth;
    this.now = now;
  }

  private revoke(id: string) {
    this.unavailablePages.add(id);
    this.revokedDuringRefresh.add(id);
  }

  private isVisible(page: ManualPage) {
    if (this.currentPages) {
      const latest = this.currentPages.get(page.id);
      if (!latest || latest.sourceParent !== page.sourceParent) return false;
    }
    const ids = [this.rootPageId, page.id, ...page.breadcrumbs.map(parent => parent.id)];
    return ids.every(id => !this.unavailablePages.has(id) && !this.unavailablePages.has(this.databasePages.get(id) ?? ""));
  }

  private async refresh() {
    this.revokedDuringRefresh.clear();
    this.rootRead = this.gateway.retrievePage(this.rootPageId).then(page => {
      assertReadable(page);
      return page;
    }).catch(error => {
      if (isUnavailable(error)) this.revoke(this.rootPageId);
      throw error;
    });
    const snapshot = await this.fetchSnapshot(undefined, undefined, await this.rootRead);
    this.setCurrentPages(snapshot);
    for (const page of snapshot.pages) {
      if (!this.revokedDuringRefresh.has(page.id)) this.unavailablePages.delete(page.id);
    }
    return snapshot;
  }

  private setCurrentPages(snapshot: ManualSnapshot) {
    this.currentPages = new Map(snapshot.pages.map(page => [page.id, page]));
    this.databasePages.clear();
    this.pendingPages.clear();
    const recordDatabases = (blocks: ManualBlock[]) => {
      for (const block of blocks) {
        if (block.type === "child_database") {
          if (block.isLoaded && !this.revokedDuringRefresh.has(block.id)) this.unavailablePages.delete(block.id);
          for (const child of block.children) {
            if (child.type === "child_page") this.databasePages.set(child.pageId, block.id);
          }
        }
        recordDatabases(block.children);
      }
    };
    for (const page of snapshot.pages) recordDatabases(page.blocks);
  }

  async getSnapshot(force = false): Promise<CachedManualSnapshot> {
    const data = await this.cache.get(() => this.refresh(), force);
    if (!this.currentPages) this.setCurrentPages(data.snapshot);
    if (data.warning === "initial" || data.warning === "index") {
      // Share the first provider read with the crawl. Never expose an initial index
      // before the current integration has confirmed access to its root.
      const root = await this.rootRead;
      const expected = data.snapshot.pages.find(page => page.id === this.rootPageId);
      if (!root || !expected?.sourceParent || sourceParent(root) !== expected.sourceParent) {
        this.revoke(this.rootPageId);
      }
    }
    if (this.unavailablePages.has(this.rootPageId)) throw new Error("Manual root unavailable");
    if (!this.unavailablePages.size) return data;
    const pages = data.snapshot.pages.filter(page => this.isVisible(page));
    const visible = new Set(pages.map(page => page.id));
    const prune = (blocks: ManualBlock[]): ManualBlock[] => blocks.flatMap(block => {
      if (block.type === "child_page" && !visible.has(block.pageId)) return [];
      if (block.type === "link_to_page" && block.targetType === "page_id" && !visible.has(block.targetId)) return [];
      if (block.type === "child_database" && this.unavailablePages.has(block.id)) return [];
      return [{ ...block, children: prune(block.children) }];
    });
    return { ...data, snapshot: { ...data.snapshot, pages: pages.map(page => pageFromBlocks({ ...page, blocks: prune(page.blocks) })) } };
  }

  async checkAccess(pages: ManualPage[], snapshot: ManualSnapshot, verifyTitles = false) {
    // Check shared ancestors once, including the root of shortcut targets.
    const ids = new Set([this.rootPageId]);
    for (const page of pages) {
      ids.add(page.id);
      for (const parent of page.breadcrumbs) ids.add(parent.id);
    }
    const verify = async (id: string) => {
      const expected = snapshot.pages.find(item => item.id === id);
      try {
        const current = await this.gateway.retrievePage(id);
        assertReadable(current);
        if (!expected?.sourceParent || sourceParent(current) !== expected.sourceParent) {
          throw Object.assign(new Error("Manual page moved"), { status: 404 });
        }
        if (verifyTitles && pages.some(page => page.id === id) && pageTitle(current, "") !== expected.title) {
          throw new Error("Manual title changed");
        }
        return !!expected.lastEditedTime && current.last_edited_time === expected.lastEditedTime;
      } catch (error) {
        if (isUnavailable(error)) this.revoke(id);
        throw error;
      }
    };
    // The concern index can reference dozens of pages. Limit the number of
    // simultaneous provider reads without repeating checks of shared ancestors.
    const pending = [...ids];
    const unchanged: boolean[] = [];
    await Promise.all(Array.from({ length: Math.min(3, pending.length) }, async () => {
      while (pending.length) {
        const id = pending.shift()!;
        unchanged.push(await verify(id));
      }
    }));
    if (pages.some(page => !this.isVisible(page))) throw new Error("Manual page unavailable");
    return unchanged.every(Boolean);
  }

  async getPage(data: CachedManualSnapshot, page: ManualPage, urgent = false): Promise<ManualPage | undefined> {
    if (!this.isVisible(page)) return;
    if (data.source !== "stale") return page;
    let pending = this.pendingPages.get(page.id);
    if (!pending) {
      pending = this.fetchSnapshot(page, data.snapshot).then(async result => {
        await this.checkAccess([page], data.snapshot);
        return result.pages[0];
      });
      this.pendingPages.set(page.id, pending);
      const clear = () => {
        if (this.pendingPages.get(page.id) === pending) this.pendingPages.delete(page.id);
      };
      // A navigation and its prefetch often arrive just after one another.
      void pending.then(() => { setTimeout(clear, PAGE_REUSE_MS).unref(); }, clear);
    }
    try {
      const current = await pending;
      return this.isVisible(page) ? current : undefined;
    } catch (error) {
      if (isUnavailable(error) || !this.isVisible(page)) return;
      const age = this.now().getTime() - Date.parse(data.snapshot.syncedAt);
      if (!urgent && data.warning === "initial" && age >= 0 && age < initialBodyLifetime
          && page.sourceParent) {
        try {
          await this.checkAccess([page], data.snapshot);
        } catch (accessError) {
          if (isUnavailable(accessError)) return;
          throw accessError;
        }
        return this.isVisible(page) ? page : undefined;
      }
      throw error;
    }
  }

  async verifyPages(snapshot: ManualSnapshot, ids: string[]) {
    for (const id of ids) {
      const page = snapshot.pages.find(item => item.id === id);
      const current = await this.gateway.retrievePage(id);
      if (!page?.lastEditedTime || current.last_edited_time !== page.lastEditedTime ||
        current.in_trash || current.is_archived || current.archived) return false;
    }
    return true;
  }

  private async fetchSnapshot(single?: ManualPage, index?: ManualSnapshot, rootPage?: NotionRecord): Promise<ManualSnapshot> {
    const emergency = single?.title.trim() === "緊急時対応";
    const pages: ManualPage[] = [];
    const pageIds = new Set<string>();
    const pagesById = new Map<string, ManualPage>();
    const blockIds = new Set<string>();
    const slugs = new Set<string>();
    const databaseRowRequests = new Map<string, Promise<NotionRecord[]>>();
    const pageLinks: ManualLinkToPageBlock[] = [];

    const uniqueSlug = (title: string, id: string) => {
      const base = createSlug(title, id);
      if (!slugs.has(base)) {
        slugs.add(base);
        return base;
      }
      const unique = `${base}-${id.replace(/[^a-zA-Z0-9]/g, "").slice(-8) || "page"}`;
      slugs.add(unique);
      return unique;
    };

    const listAllChildren = async (id: string): Promise<NotionRecord[]> => {
      const blocks: NotionRecord[] = [];
      let cursor: string | undefined;
      do {
        const page = await this.gateway.listBlockChildren(id, cursor);
        blocks.push(...page.results);
        cursor = page.hasMore ? page.nextCursor : undefined;
      } while (cursor);
      return blocks;
    };

    const listDatabaseRows = (databaseId: string): Promise<NotionRecord[]> => {
      const pending = databaseRowRequests.get(databaseId);
      if (pending) return pending;

      const request = (async () => {
        const database = await this.gateway.retrieveDatabase(databaseId);
        const dataSources = Array.isArray(database.data_sources) ? database.data_sources : [];
        const dataSourceIds = new Set<string>();
        const rowIds = new Set<string>();
        const rows: NotionRecord[] = [];

        for (const value of dataSources) {
          const source = value && typeof value === "object" ? (value as NotionRecord) : {};
          if (typeof source.id !== "string" || dataSourceIds.has(source.id)) continue;
          dataSourceIds.add(source.id);

          let cursor: string | undefined;
          do {
            const result = await this.gateway.queryDataSource(source.id, cursor);
            for (const row of result.results) {
              if (row.object !== "page" || typeof row.id !== "string" || rowIds.has(row.id)) continue;
              rowIds.add(row.id);
              rows.push(row);
            }
            cursor = result.hasMore ? result.nextCursor : undefined;
          } while (cursor);
        }
        return rows;
      })();

      databaseRowRequests.set(databaseId, request);
      return request;
    };

    const fetchPage = async (
      pageId: string,
      fallbackTitle: string,
      parent?: ManualPage,
      depth = 0,
      retrievedPage?: NotionRecord,
    ): Promise<ManualPage | undefined> => {
      if (depth > this.maxDepth) return undefined;
      const existingPage = pagesById.get(pageId);
      if (existingPage) return existingPage;
      if (pageIds.has(pageId)) return undefined;
      pageIds.add(pageId);
      let rawPage: NotionRecord;
      try {
        rawPage = retrievedPage ?? await this.gateway.retrievePage(pageId);
        assertReadable(rawPage);
        if (single && (!single.sourceParent || sourceParent(rawPage) !== single.sourceParent)) {
          throw Object.assign(new Error("Manual page moved"), { status: 404 });
        }
      } catch (error) {
        if (isUnavailable(error)) this.revoke(pageId);
        throw error;
      }
      const title = pageTitle(rawPage, fallbackTitle || "無題のマニュアル");
      const slug = single?.slug ?? uniqueSlug(title, pageId);
      const breadcrumbs: ManualBreadcrumb[] = single?.breadcrumbs ??
        (parent ? [...parent.breadcrumbs, { id: parent.id, title: parent.title, slug: parent.slug }] : []);

      const blocks: ManualBlock[] = [];
      try {
        const rawBlocks = await listAllChildren(pageId);
        // Independent emergency sections can be fetched together. Keep the
        // original order even if the second request completes first.
        let next = 0;
        const readSections = async () => {
          while (next < rawBlocks.length) {
            const position = next++;
            blocks[position] = await fetchBlock(rawBlocks[position], depth + 1, new Set());
          }
        };
        if (emergency) {
          try {
            await Promise.all([readSections(), readSections()]);
          } catch (error) {
            next = rawBlocks.length;
            throw error;
          }
        } else {
          await readSections();
        }
      } catch (error) {
        if (isUnavailable(error)) this.revoke(pageId);
        throw error;
      }

      const manualPage = pageFromBlocks({
        id: pageId,
        title,
        slug,
        ...(parent ? { parentId: parent.id } : single?.parentId ? { parentId: single.parentId } : {}),
        breadcrumbs,
        sourceParent: sourceParent(rawPage),
        blocks,
        ...(typeof rawPage.last_edited_time === "string" ? { lastEditedTime: rawPage.last_edited_time } : {}),
      });
      pages.push(manualPage);
      pagesById.set(pageId, manualPage);
      if (single && index) {
        const links = new Map(index.pages.map(item => [item.id, item]));
        const attachKnownLinks = (items: ManualBlock[]) => {
          for (const block of items) {
            if (block.type === "child_page" || block.type === "link_to_page") {
              const target = links.get(block.type === "child_page" ? block.pageId : block.targetId);
              if (target && this.isVisible(target)) {
                block.slug = target.slug;
                block.title = target.title;
              }
            }
            attachKnownLinks(block.children);
          }
        };
        attachKnownLinks(blocks);
      } else {
        await attachLinkedPages(blocks, manualPage, depth);
      }
      return manualPage;
    };

    const attachLinkedPages = async (
      blocks: ManualBlock[],
      parent: ManualPage,
      depth: number,
    ): Promise<void> => {
      for (const block of blocks) {
        if (block.type === "child_page") {
          try {
            const childPage = await fetchPage(block.pageId, block.title, parent, depth + 1);
            if (childPage) block.slug = childPage.slug;
          } catch (error) {
            if (!isUnavailable(error)) throw error;
          }
          continue;
        }

        if (block.type === "child_database") {
          let rows: NotionRecord[];
          try {
            rows = await listDatabaseRows(block.id);
          } catch (error) {
            if (!isUnavailable(error)) throw error;
            this.revoke(block.id);
            continue;
          }

          block.isLoaded = true;
          for (const row of rows) {
            if (typeof row.id !== "string") continue;
            try {
              const childPage = await fetchPage(
                row.id,
                pageTitle(row, "無題のマニュアル"),
                parent,
                depth + 1,
                row,
              );
              if (!childPage) continue;
              block.children.push({
                id: childPage.id,
                children: [],
                type: "child_page",
                title: childPage.title,
                pageId: childPage.id,
                slug: childPage.slug,
              });
            } catch (error) {
              if (!isUnavailable(error)) throw error;
            }
          }
          continue;
        }

        if (block.type === "link_to_page") {
          if (block.targetType === "page_id") pageLinks.push(block);
          continue;
        }

        await attachLinkedPages(block.children, parent, depth + 1);
      }
    };

    const fetchBlock = async (rawBlock: NotionRecord, depth: number, ancestry: Set<string>): Promise<ManualBlock> => {
      const id = typeof rawBlock.id === "string" ? rawBlock.id : "unknown-block";
      const type = typeof rawBlock.type === "string" ? rawBlock.type : "unknown";
      const childPageSlug = type === "child_page" ? createSlug(blockTitle(rawBlock), id) : undefined;
      if (depth > this.maxDepth || ancestry.has(id) || blockIds.has(id)) {
        return blockFromNotion(rawBlock, [], childPageSlug);
      }
      blockIds.add(id);
      const nextAncestry = new Set(ancestry).add(id);
      let children: ManualBlock[] = [];
      if (
        rawBlock.has_children === true &&
        type !== "child_page" &&
        type !== "child_database"
      ) {
        const rawChildren = await listAllChildren(id);
        if (emergency) {
          // No additional fan-out inside either of the two active sections.
          for (const child of rawChildren) children.push(await fetchBlock(child, depth + 1, nextAncestry));
        } else {
          children = await Promise.all(rawChildren.map(child => fetchBlock(child, depth + 1, nextAncestry)));
        }
      }
      return blockFromNotion(rawBlock, children, childPageSlug);
    };

    const root = await fetchPage(single?.id ?? this.rootPageId, single?.title ?? "スタッフマニュアル", undefined, 0, rootPage);
    if (!root) throw new Error("Unable to build the Notion root page");

    for (let index = 0; index < pageLinks.length; index += 1) {
      const block = pageLinks[index];
      let target = pagesById.get(block.targetId);
      if (!target) {
        try {
          target = await fetchPage(block.targetId, "リンク先のマニュアル");
        } catch {
          // A broken shortcut must not hide the rest of the manual.
          continue;
        }
      }
      if (!target) continue;
      block.title = target.title;
      block.slug = target.slug;
    }

    return { rootPageId: this.rootPageId, pages, syncedAt: this.now().toISOString() };
  }
}

let defaultRepository: NotionManualRepository | undefined;

/** Server entry point. Tokens stay in this module and are never returned. */
export function getManualRepository(): NotionManualRepository {
  if (defaultRepository) return defaultRepository;
  const token = process.env.NOTION_TOKEN;
  const rootPageId = process.env.NOTION_ROOT_PAGE_ID;
  if (!token || !rootPageId) throw new Error("Notion is not configured");
  const initial = process.env.NODE_ENV === "production" ? readInitialManual(token, rootPageId) : undefined;
  defaultRepository = new NotionManualRepository({
    gateway: new NotionSdkGateway({ token }),
    rootPageId,
    cache: new ManualSnapshotCache({ initial }),
  });
  return defaultRepository;
}
