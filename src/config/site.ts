const name = process.env.NEXT_PUBLIC_SITE_NAME?.trim();

export const siteConfig = {
  name: !name || name === "はまスイ Staff Guide" ? "はまスイ指導マニュアル" : name,
  description: "はまだスイミングスクールの指導・安全対応・業務手順を確認できます。",
  safetyKeywords: ["安全", "緊急", "救命", "事故"],
  categoryIcons: {
    安全: "!",
    緊急: "!",
    指導: "水",
    初級: "1",
    中級: "2",
    上級: "3",
    新人: "新",
    送迎: "車",
  } satisfies Record<string, string>,
} as const;

export function iconForCategory(title: string): string {
  const match = Object.entries(siteConfig.categoryIcons).find(([keyword]) =>
    title.includes(keyword),
  );
  return match?.[1] ?? "水";
}

export function isSafetyTitle(title: string): boolean {
  return siteConfig.safetyKeywords.some((keyword) => title.includes(keyword));
}
