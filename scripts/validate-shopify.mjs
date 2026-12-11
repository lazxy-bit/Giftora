import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
const toolkit = process.argv[2];
if (!toolkit) throw new Error("Pass the Shopify skill scripts directory.");
let failed = false;
const common = ["--model", "gpt-6", "--client-name", "codex", "--client-version", "none", "--revision", "1"];
function validate(args) {
  const result = spawnSync(process.execPath, [path.join(toolkit, "validate.mjs"), ...args, ...common], { encoding: "utf8", timeout: 60000 });
  process.stdout.write(result.stdout || ""); process.stderr.write(result.stderr || "");
  if (result.status !== 0) failed = true;
}
for (const file of ["settings.server.ts", "inventory.server.ts"]) {
  const code = fs.readFileSync("app/lib/" + file, "utf8");
  let i = 0;
  for (const match of code.matchAll(/\x60#graphql([\s\S]*?)\x60/g)) validate(["--api", "admin", "--version", "2026-10", "--code", match[1], "--artifact-id", file + "-" + i++]);
}
for (const file of ["add-to-gift-box.liquid", "gift-box-tray.liquid"]) validate(["--api", "liquid", "--context", "app", "--filetype", "blocks", "--filename", file, "--file", "extensions/giftora/blocks/" + file, "--artifact-id", file]);
validate(["--api", "polaris-app-home", "--version", "2", "--file", "app/routes/app._index.tsx", "--artifact-id", "giftora-admin"]);
process.exitCode = failed ? 1 : 0;
