import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { nativePackageFiles } from "../bakery-robots/native-package-files.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const IMAGE = join(root, "services/bakery-simulation/image");

const portal = createRequire(join(root, "apps/portal/package.json"));
const { build } = createRequire(portal.resolve("vite"))("esbuild");

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

async function serverModule() {
  const compiled = await build({
    absWorkingDir: root,
    entryPoints: ["services/bakery-simulation/server.mjs"],
    bundle: true,
    format: "esm",
    platform: "node",
    target: "node22",
    legalComments: "none",
    write: false,
    logLevel: "warning",
  });
  return Buffer.from(compiled.outputFiles[0].contents);
}

async function stagedFiles() {
  const files = new Map([["server.mjs", await serverModule()]]);
  for (const file of nativePackageFiles(root)) {
    const path = join(root, file);
    if (!existsSync(path))
      throw new Error(
        `${file} is missing. Run: node scripts/repo-binaries.mjs fetch assets`,
      );
    files.set(file, readFileSync(path));
  }
  return files;
}

export async function stageSimulationImage() {
  const files = await stagedFiles();
  rmSync(IMAGE, { recursive: true, force: true });
  for (const [file, content] of files) {
    const path = join(IMAGE, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
  }
  return { files: files.size, server: sha256(files.get("server.mjs")) };
}

async function staleFiles() {
  const stale = [];
  for (const [file, content] of await stagedFiles()) {
    const path = join(IMAGE, file);
    if (!existsSync(path) || sha256(readFileSync(path)) !== sha256(content))
      stale.push(file);
  }
  return stale;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv[2] === "--check") {
    const stale = await staleFiles();
    if (stale.length > 0) {
      console.error(
        `The staged simulation image differs in ${stale.length} file(s): ${stale.slice(0, 5).join(", ")}`,
      );
      process.exit(1);
    }
    console.log("The staged simulation image is current.");
  } else {
    const staged = await stageSimulationImage();
    console.log(
      `Staged ${staged.files} files in services/bakery-simulation/image (server ${staged.server.slice(0, 12)}).`,
    );
  }
}
