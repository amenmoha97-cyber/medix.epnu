import { execFileSync } from "node:child_process";
import { mkdirSync, copyFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
rmSync("dist", { recursive: true, force: true });
const files = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8" }).split("\0");
for (const file of files) {
  if (!file || file.split("/").some(part => part.startsWith(".")) ||
      /^(dist|scripts|node_modules)\//.test(file) ||
      !/\.(html|css|js|mjs|json|png|jpe?g|webp|svg|ico|gif|woff2?|ttf|mp3|mp4|wav|ogg|pdf)$/i.test(file) ||
      /(^|\/)(worker\.js|wrangler\.jsonc|package(-lock)?\.json|.*(backup|export|secret|credential).*)$/i.test(file)) continue;
  const dest = join("dist", file);
  mkdirSync(dirname(dest), { recursive: true });
  copyFileSync(file, dest);
}
