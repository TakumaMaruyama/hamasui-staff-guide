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
  writeInitialManual(snapshot, process.env.NOTION_TOKEN);
  console.log("Manual index prepared.");
} catch {
  console.error("Could not prepare the manual index. Check Notion access and the deployment configuration.");
  process.exitCode = 1;
} finally {
  rmSync(output, { recursive: true, force: true });
}
