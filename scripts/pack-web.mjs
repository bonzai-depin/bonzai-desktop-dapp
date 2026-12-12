#!/usr/bin/env node
// Packs BonzAI on the web for bonzai.sh: builds it with its files under /app/, and writes one archive
// with its checksum. A published release attaches both (.github/workflows/web-release.yml); the website
// takes the latest release's archive whenever it builds.
//   npm run pack:web            -> out/web/bonzai-web.tar.gz and bonzai-web.tar.gz.sha256
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(new URL("..", import.meta.url).pathname);
const { version } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const out = join(root, "out/web"), built = join(out, "app"), archive = join(out, "bonzai-web.tar.gz");
const run = (command, args, env = {}) => {
  const done = spawnSync(command, args, { cwd: root, stdio: "inherit", env: { ...process.env, ...env } });
  if (done.status !== 0) process.exit(done.status ?? 1);
};

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
run("npx", ["vite", "build", "--config", "vite.web.config.ts", "--outDir", built, "--emptyOutDir"], { BONZAI_WEB_BASE: "/app/" });
run("tar", ["-czf", archive, "-C", out, "app"]);
const sha256 = createHash("sha256").update(readFileSync(archive)).digest("hex");
writeFileSync(`${archive}.sha256`, `${sha256}  bonzai-web.tar.gz\n`);
console.log(`\n${archive} (${version})\nsha256 ${sha256}`);
