import { NotionGuideStore } from "./notion";
import { GuideService } from "./service";
import { Unavailable } from "./records";

let current: GuideService | undefined;
export function guideService() {
  const env = process.env;
  if (env.GUIDE_ENABLED !== "true") throw new Unavailable();
  if (current) return current;
  const sources = {
    public: env.GUIDE_PUBLIC_SOURCE_ID ?? "",
    private: env.GUIDE_PRIVATE_SOURCE_ID ?? "",
    class: env.GUIDE_CLASS_SOURCE_ID ?? "",
  };
  const ids = Object.values(sources).map(id => id.toLowerCase().replaceAll("-", ""));
  const secret = env.GUIDE_SIGNING_KEY;
  const token = env.GUIDE_NOTION_TOKEN;
  if (!secret || secret.length < 32 || !token || !env.NOTION_TOKEN || token === env.NOTION_TOKEN ||
    ids.some(id => !/^[a-f0-9]{32}$/.test(id)) || new Set(ids).size !== 3) throw new Unavailable();
  current = new GuideService(new NotionGuideStore(token, sources), secret);
  return current;
}
