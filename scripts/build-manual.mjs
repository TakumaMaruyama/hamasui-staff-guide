import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { rmSync, writeFileSync } from "node:fs";

const output = ".next/manual-build";
const require = createRequire(import.meta.url);

try {
  if (process.env.GUIDE_ENABLED === "true") {
    throw new Error("Autoscale requires the read-only manual configuration.");
  }
  execFileSync(process.execPath, ["node_modules/typescript/bin/tsc", "-p", "scripts/tsconfig.json"], {
    stdio: "inherit",
  });
  writeFileSync(output + "/package.json", '{"type":"commonjs"}');
  const { getManualRepository } = require("../" + output + "/src/lib/notion/repository.js");
  const { writeInitialManual } = require("../" + output + "/src/lib/notion/initial-manual.js");
  const { snapshot } = await getManualRepository().getSnapshot(true);
  const { notionAsset } = require("../" + output + "/src/lib/manuals/media.js");
  const attachments = { managed: 0, unmanaged: 0, unsupported: 0 };
  const count = blocks => {
    for (const block of blocks) {
      if (block.media?.url) {
        if (notionAsset(block.media.url)) attachments.managed++;
        else if (block.media.external) attachments.unmanaged++;
        else attachments.unsupported++;
      }
      count(block.children);
    }
  };
  for (const page of snapshot.pages) count(page.blocks);
  console.log("Attachment counts:", attachments);
  writeInitialManual(snapshot, process.env.NOTION_TOKEN);
  console.log("Manual index prepared.");
} catch {
  console.error("Could not prepare the manual index. Check Notion access and the deployment configuration.");
  process.exitCode = 1;
} finally {
  rmSync(output, { recursive: true, force: true });
}
