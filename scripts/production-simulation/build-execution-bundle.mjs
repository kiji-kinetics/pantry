import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  CELL_CHECKPOINT_SCHEMA_VERSION,
  HOST_PROTOCOL_VERSION,
  executionManifest,
} from "../../packages/production-simulation/src/index.ts";
import { mountPack } from "../../packages/production-simulation/src/native/model-packs.ts";
import { exchangeNow } from "../../packages/production-simulation/src/native/wasm-transport.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
export const ENGINE_FILE = "production-engine.mjs";
export const MANIFEST_FILE = "execution.json";
const PORTAL_RETAINED = join(
  root,
  "apps/portal/public/bakery-physics/executions",
);
const PORTAL_PIN = join(
  root,
  "packages/production-simulation/src/execution-manifest.generated.ts",
);

const portal = createRequire(join(root, "apps/portal/package.json"));
const { build } = createRequire(portal.resolve("vite"))("esbuild");

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

export async function runtimeModule(directory) {
  const descriptor = JSON.parse(
    readFileSync(join(directory, "bundle.json"), "utf8"),
  );
  const { default: createBakeryModule } = await import(
    pathToFileURL(join(directory, "bakery-native.js")).href
  );
  const module = await createBakeryModule({
    locateFile(file) {
      return join(directory, file);
    },
  });
  if (descriptor.schemaVersion >= 2)
    for (const [key, file] of Object.entries(descriptor.files))
      if (key.startsWith("pack:"))
        mountPack(module.FS, checkedFile(directory, file));
  return module;
}

function checkedFile(directory, { file, sha256: digest, byteLength }) {
  const bytes = readFileSync(join(directory, file));
  if (bytes.length !== byteLength || sha256(bytes) !== digest)
    throw new Error(`Runtime file ${file} is not what its bundle names`);
  return bytes;
}

export function hostCommand(module, command) {
  const encoder = new TextEncoder();
  return JSON.parse(
    exchangeNow(
      module,
      { encode: encoder.encode.bind(encoder), decode: decodeText },
      JSON.stringify(command),
    ),
  );
}

export function runAppliance(module, file) {
  const reply = hostCommand(module, {
    op: "appliance",
    request: JSON.parse(file),
  });
  if (reply.kind !== "appliance")
    throw new Error(`The appliance run failed: ${JSON.stringify(reply)}`);
  return reply.file;
}

function decodeText(bytes) {
  return new TextDecoder().decode(bytes);
}

export function runtimeFiles(directory) {
  const descriptor = JSON.parse(
    readFileSync(join(directory, "bundle.json"), "utf8"),
  );
  const files = [];
  for (const file of Object.values(descriptor.files)) {
    checkedFile(directory, file);
    files.push({
      file: file.file,
      sha256: file.sha256,
      byteLength: file.byteLength,
    });
  }
  return { id: descriptor.id, files };
}

export const OVEN_CELL = Object.freeze({
  fixture: "oven-rack",
  robot: "universal-robots-ur5e",
});

export const SPANNER_OVEN_CELL = Object.freeze({
  fixture: "spanner-oven-rack",
  robot: "fairino-fr10",
});

export async function prepareCell(directory, cell, definition = {}) {
  return defineCell(await runtimeModule(directory), cell, definition);
}

export function defineCell(module, cell, definition = {}) {
  const fixture = definition.fixture ?? "rack";
  const reply = hostCommand(module, {
    op: "define",
    definition:
      fixture === "rack" ||
      fixture === "oven-rack" ||
      fixture === "spanner-oven-rack" ||
      fixture === "pan-staging"
        ? { fixture, cell, robot: "fairino-fr10", ...definition }
        : { fixture, cell, ...definition },
  });
  if (reply.kind !== "defined")
    throw new Error(
      `The host refused the definition: ${JSON.stringify(reply)}`,
    );
  return reply.definition;
}

async function compile(runtimeDirectory, banner) {
  const compiled = await build({
    absWorkingDir: root,
    entryPoints: [
      "areas/kitchen/ui/features/production-run/execution-worker.ts",
    ],
    alias: {
      "bakery-runtime-module": join(runtimeDirectory, "bakery-native.js"),
    },
    external: ["module", "node:*", "fs", "path", "url", "crypto"],
    bundle: true,
    format: "esm",
    platform: "neutral",
    mainFields: ["module", "main"],
    target: "es2022",
    legalComments: "none",
    minifyWhitespace: true,
    banner: banner === undefined ? {} : { js: banner },
    write: false,
    logLevel: "warning",
  });
  return Buffer.from(compiled.outputFiles[0].contents);
}

async function describe(runtimeDirectory, banner) {
  const engineBytes = await compile(runtimeDirectory, banner);
  const definition = await prepareCell(runtimeDirectory, "identity");
  const manifest = await executionManifest(
    {
      backend: "browser",
      protocolVersion: HOST_PROTOCOL_VERSION,
      checkpointSchemaVersion: CELL_CHECKPOINT_SCHEMA_VERSION,
      controllerSourceHash: definition.execution.controllerSourceHash,
      controllerHash: definition.execution.controllerHash,
      runtimeHash: definition.execution.runtimeHash,
    },
    {
      file: ENGINE_FILE,
      sha256: sha256(engineBytes),
      byteLength: engineBytes.length,
    },
    runtimeFiles(runtimeDirectory),
  );
  return { manifest, engineBytes };
}

export async function buildExecutionBundle(runtimeDirectory, retained, banner) {
  const { manifest, engineBytes } = await describe(
    resolve(runtimeDirectory),
    banner,
  );
  const directory = join(retained, manifest.bundle.id);
  mkdirSync(directory, { recursive: true });
  for (const [file, bytes] of [
    [ENGINE_FILE, engineBytes],
    [MANIFEST_FILE, `${JSON.stringify(manifest, null, 2)}\n`],
  ]) {
    const path = join(directory, file);
    if (!existsSync(path)) writeFileSync(path, bytes);
    else if (sha256(readFileSync(path)) !== sha256(bytes))
      throw new Error(`Retained file ${path} differs from this build`);
  }
  return { manifest, directory };
}

function pinned() {
  const source = existsSync(PORTAL_PIN) ? readFileSync(PORTAL_PIN, "utf8") : "";
  return /"?id"?: "([a-f0-9]{64})"/u.exec(source)?.[1] ?? null;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const extra = process.argv.slice(4);
  const uploadToR2 = extra.length === 1 && extra[0] === "--upload";
  if (
    (process.argv.length !== 4 && !uploadToR2) ||
    (uploadToR2 && process.argv[3] !== "--install-portal")
  )
    throw new Error(
      "Provide the runtime bundle directory, then the retained bundles directory, --install-portal [--upload] or --check.",
    );
  const runtimeDirectory = resolve(process.argv[2]);
  const mode = process.argv[3];
  if (mode === "--check") {
    const { manifest } = await describe(runtimeDirectory);
    if (pinned() !== manifest.bundle.id)
      throw new Error(
        `The Portal pins ${pinned()}, and this source builds ${manifest.bundle.id}. Rebuild with --install-portal.`,
      );
    console.log(`Execution bundle is current: ${manifest.bundle.id}`);
  } else {
    const built = await buildExecutionBundle(
      runtimeDirectory,
      mode === "--install-portal" ? PORTAL_RETAINED : resolve(mode),
    );
    if (mode === "--install-portal") {
      writeFileSync(
        PORTAL_PIN,
        `// Generated by build-execution-bundle.mjs from the engine source and the\n// runtime bundle named below. Rebuild it when either changes.\nexport const PRODUCTION_EXECUTION_MANIFEST = ${JSON.stringify(built.manifest, null, 2)} as const;\n`,
      );
      const relativeBundle = `apps/portal/public/bakery-physics/executions/${built.manifest.bundle.id}`;
      if (uploadToR2) {
        execFileSync(
          process.execPath,
          [join(root, "scripts/repo-binaries.mjs"), "upload", relativeBundle],
          { cwd: root, stdio: "inherit" },
        );
      } else {
        console.log(
          `Upload the new execution bundle to R2 before committing: node scripts/repo-binaries.mjs upload ${relativeBundle}`,
        );
      }
    }
    console.log(`Execution bundle: ${built.directory}`);
  }
}
