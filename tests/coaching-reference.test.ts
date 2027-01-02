import { describe, expect, it } from "vitest";
import { coachingReferenceAssets, COACHING_REFERENCE_FILES } from "../src/lib/manuals/coaching-reference";
import type { ManualSnapshot } from "../src/types/manual";

const style = {
  bold: false,
  italic: false,
  underline: false,
  strikethrough: false,
  code: false,
  color: "default",
};

describe("Notion coaching reference images", () => {
  it("keeps the six requested files in guide order and uses their current URLs and captions", () => {
    const snapshot: ManualSnapshot = {
      rootPageId: "root",
      syncedAt: "test",
      pages: [{
        id: "root",
        title: "スタッフガイド",
        slug: "root",
        breadcrumbs: [],
        plainText: "",
        headings: [],
        blocks: COACHING_REFERENCE_FILES.slice().reverse().map((reference) => ({
          id: reference.name,
          type: "image" as const,
          media: {
            name: reference.name,
            external: true, url: `https://notion-cdn.example.test/current/${reference.name}?version=2`,
            caption: [{ text: `説明 ${reference.name}`, style }],
          },
          children: [],
        })),
      }],
    };

    const references = coachingReferenceAssets(snapshot);
    expect(references.map((asset) => asset.name)).toEqual(COACHING_REFERENCE_FILES.map((asset) => asset.name));
    expect(references.map((asset) => asset.src)).toEqual(COACHING_REFERENCE_FILES.map((asset) =>
      `https://notion-cdn.example.test/current/${asset.name}?version=2`,
    ));
    expect(references.map((asset) => asset.caption)).toEqual(COACHING_REFERENCE_FILES.map((asset) => `説明 ${asset.name}`));
  });

  it("uses the current map copy when both map files are present", () => {
    const snapshot: ManualSnapshot = {
      rootPageId: "root", syncedAt: "test", pages: [{
        id: "root", title: "指導内容", slug: "guide", breadcrumbs: [], plainText: "", headings: [],
        blocks: ["hs-v4-map.svg", "hs-v4-mapcopy.svg"].map(name => ({
          id: name, type: "image", media: { external: true, url: "https://example.test/" + name, caption: [] }, children: [],
        })),
      }],
    };
    expect(coachingReferenceAssets(snapshot)[1]).toMatchObject({
      src: "https://example.test/hs-v4-mapcopy.svg", page: { slug: "guide" },
    });
  });

  it("does not fabricate a fallback URL when a reference image is missing", () => {
    const snapshot: ManualSnapshot = { rootPageId: "root", syncedAt: "test", pages: [] };
    expect(coachingReferenceAssets(snapshot).every((asset) => asset.src === undefined)).toBe(true);
  });
});
