import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ConcernFinder } from "@/src/components/guide/concern-finder";
import type { Concern } from "@/src/lib/guide/concerns";

function renderAnswer(answer: string) {
  const entry: Concern = {
    id: "sample", field: "子どもの泳ぎ", topic: "練習", question: "練習を選ぶ",
    answer, urgent: true, links: [{ title: "資料", href: "/manual/sample" }],
  };
  return renderToStaticMarkup(<ConcernFinder entries={[entry]} />);
}

describe("悩みの回答表示", () => {
  it("行頭の見出しを本文と分け、安全案内と記事の順序を守る", () => {
    const html = renderAnswer("見るところ　表情を見ます。\n試すこと　動きを確認します。\n声かけ　「どうだった？」");
    expect(html).toContain("<h3>見るところ</h3><p>表情を見ます。</p>");
    expect(html).toContain("<h3>試すこと</h3><p>動きを確認します。</p>");
    expect(html).toContain("<h3>声かけ</h3><p>「どうだった？」</p>");
    expect(html.indexOf('href="/emergency"')).toBeLessThan(html.indexOf("<h3>見るところ</h3>"));
    expect(html.indexOf('href="/manual/sample"')).toBeGreaterThan(html.indexOf("<h3>声かけ</h3>"));
  });

  it.each([
    ["確認", "進め方", "声かけ・合図"],
    ["確認", "伝え方の例", "次の対応"],
  ])("運営・保護者対応の見出しを区別する（%s、%s、%s）", (...labels) => {
    const html = renderAnswer(labels.map(label => label + "　本文").join("\n"));
    for (const label of labels) expect(html).toContain("<h3>" + label + "</h3><p>本文</p>");
  });

  it("見出し以外の文・改行・本文中の同じ語を残す", () => {
    const answer = "文章の途中の声かけ　例です。\n自由文の続き。\n\n声かけを考えます。";
    expect(renderAnswer(answer)).toContain("<p>" + answer + "</p>");
    expect(renderAnswer("見るところ　説明です。\n補足　この行は本文です。"))
      .toContain("<h3>見るところ</h3><p>説明です。\n補足　この行は本文です。</p>");
  });
});
