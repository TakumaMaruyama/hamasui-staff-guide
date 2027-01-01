import { afterEach, describe, expect, it, vi } from "vitest";
import ConcernsPage from "@/app/(protected)/concerns/page";
import { loadCurrentPage, loadManualSnapshot } from "@/src/lib/manuals/server";
import { getManualRepository } from "@/src/lib/notion";
import { manualIndex } from "@/src/lib/notion/initial-manual";

vi.mock("@/src/lib/manuals/server", () => ({ loadCurrentPage: vi.fn(), loadManualSnapshot: vi.fn() }));
vi.mock("@/src/lib/notion", () => ({ getManualRepository: vi.fn() }));
afterEach(() => vi.resetAllMocks());
import { concernsFrom, fields, findConcerns } from "@/src/lib/guide/concerns";
import { blockFromNotion, pageFromBlocks } from "@/src/lib/notion/transform";

function article(id: string, title: string, rows: ReturnType<typeof blockFromNotion>[] = []) {
  return pageFromBlocks({ id, title, slug: id, breadcrumbs: [], blocks: rows });
}

function text(id: string, type: string, value: string) {
  return blockFromNotion({ id, type, [type]: { rich_text: [{ plain_text: value }] } });
}

function reference(id: string, pageId: string) {
  return blockFromNotion({ id, type: "paragraph", paragraph: { rich_text: [
    { type: "mention", mention: { type: "page", page: { id: pageId } }, plain_text: "資料" },
  ] } });
}

describe("公式記事から悩みを探す", () => {
  const source = fields.map((field, i) => article("source" + i, "悩みから探す｜" + field, [
    text("theme" + i, "heading_2", ["クロールの息継ぎ", "声かけ", "泳力差", "コース変更"][i]),
    text("question" + i, "heading_3", ["前の手が沈む", "どう伝える？", "人数が多い", "変更時期の苦情は？"][i]),
    text("answer" + i, "paragraph", "確認　様子を見る\n対応　声をかける"),
    reference("target" + i, "target"),
  ]));
  const snapshot = { rootPageId: "root", syncedAt: "test", pages: [...source, article("target", "公式記事")] };

  it("4分野の正式なメンションを内部リンクにし、言い換えで同じ回答を返す", () => {
    const entries = concernsFrom(snapshot);
    expect(entries.map(item => item.field)).toEqual(fields);
    expect(entries[0].links).toEqual([{ title: "公式記事", href: "/manual/target" }]);
    for (const term of ["ブレス", "息つぎ", "息継ぎ", "クロール 前の手"]) {
      expect(findConcerns(entries, term)).toEqual([entries[0]]);
    }
    expect(findConcerns(entries, "泳力の差")).toEqual([entries[2]]);
    expect(findConcerns(entries, "コース変更")).toEqual([entries[3]]);
    expect(findConcerns(entries, "クレーム")).toEqual([entries[3]]);
    expect(findConcerns(entries, "見つからない")).toEqual([]);
  });

  it("参照先を失った回答と、途中で切れた回答を掲載しない", () => {
    expect(concernsFrom({ ...snapshot, pages: source })).toEqual([]);
    const partial = { ...source[0], blocks: source[0].blocks.slice(0, 3) };
    expect(concernsFrom({ ...snapshot, pages: [partial, article("target", "公式記事")] })).toEqual([]);
  });

  it.each(["initial", "index"] as const)("起動直後の%sでは4分野の最新本文と関連先を直接確認する", async warning => {
    const checkAccess = vi.fn().mockResolvedValue(true);
    vi.mocked(getManualRepository).mockReturnValue({ checkAccess } as unknown as ReturnType<typeof getManualRepository>);
    vi.mocked(loadManualSnapshot).mockResolvedValue({
      ok: true, data: { source: "stale", warning, snapshot: warning === "index" ? manualIndex(snapshot) : snapshot },
    });
    vi.mocked(loadCurrentPage).mockImplementation(async (_, page) => ({
      ok: true, page: source.find(item => item.id === page.id), fallback: false,
    }));
    const page = await ConcernsPage();
    expect(page.props.children[2].props.entries).toHaveLength(4);
    expect(loadCurrentPage).toHaveBeenCalledTimes(4);
    expect(checkAccess).toHaveBeenCalledWith([expect.objectContaining({ id: "target" })], expect.anything(), true);
    checkAccess.mockRejectedValueOnce({ status: 403 });
    expect((await ConcernsPage()).props.children[2].props.entries).toEqual([]);
    vi.mocked(loadCurrentPage).mockResolvedValue({ ok: true, page: source[0], fallback: true });
    expect((await ConcernsPage()).props.children[2].props.entries).toEqual([]);
  });

  it("緊急の資料に結び付く悩みは安全案内を優先する", () => {
    const entries = concernsFrom({ ...snapshot, pages: [...source, article("target", "緊急時対応")] });
    expect(entries.every(item => item.urgent)).toBe(true);
  });
});
