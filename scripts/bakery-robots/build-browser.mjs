import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { retainApplianceBuilds } from "./retain-appliance-builds.mjs";
import { checkAssetSizes } from "./check-asset-sizes.mjs";
import { modelPacks } from "./model-packs.mjs";
import {
  cPrefixMapFlags,
  localFolders,
  refuseLocalPaths,
  rustRemapFlags,
} from "./build-paths.mjs";
import {
  MODEL_INDEX_FILE,
  MODEL_INDEX_FORMAT,
} from "../../packages/production-simulation/src/native/model-packs.ts";

const root = resolve(fileURLToPath(new URL("../../", import.meta.url)));
const manifestPath = join(
  root,
  "assets/bakery-mujoco/fr10-workcell/native/assets.json",
);
const source = resolve(process.argv[2] ?? "");
const output = resolve(process.argv[3] ?? "");
const flags = process.argv.slice(4);
const installPortal = flags.includes("--install-portal");
const uploadToR2 = flags.includes("--upload");
const unknownFlags = flags.filter(
  (flag) => flag !== "--install-portal" && flag !== "--upload",
);
const emsdk = process.env.EMSDK;

if (
  process.argv.length < 4 ||
  unknownFlags.length > 0 ||
  (uploadToR2 && !installPortal) ||
  !emsdk ||
  existsSync(output)
) {
  throw new Error(
    "Activate Emscripten 4.0.10, then run: node build-browser.mjs MUJOCO_SOURCE NEW_OUTPUT_DIRECTORY [--install-portal [--upload]]",
  );
}

const revision = execFileSync("git", ["-C", source, "rev-parse", "HEAD"], {
  encoding: "utf8",
}).trim();
if (revision !== "ac60eae30fa7e0d31315c38d9476752fb81be67e") {
  throw new Error("MuJoCo source must be pinned to 4.0.0.");
}
const compilerVersion = execFileSync("emcc", ["--version"], {
  encoding: "utf8",
});
if (!compilerVersion.includes("4.0.10")) {
  throw new Error("The browser build requires Emscripten 4.0.10.");
}

const staging = mkdtempSync(join(tmpdir(), "bakery-browser-build-"));
try {
  const build = join(staging, "build");
  const prefixMap = cPrefixMapFlags({ mujoco: source, "mujoco-build": build });
  execFileSync(
    "emcmake",
    [
      "cmake",
      "-S",
      source,
      "-B",
      build,
      "-DCMAKE_BUILD_TYPE=Release",
      "-DMUJOCO_ENABLE_LTO=ON",
      "-DMUJOCO_WASM_THREADS=OFF",
      "-DMUJOCO_BUILD_TESTS=OFF",
      "-DMUJOCO_BUILD_EXAMPLES=OFF",
      "-DMUJOCO_BUILD_SIMULATE=OFF",
      `-DCMAKE_C_FLAGS=-fwasm-exceptions -msimd128 ${prefixMap}`,
      `-DCMAKE_CXX_FLAGS=-fwasm-exceptions -msimd128 ${prefixMap}`,
    ],
    { stdio: "inherit" },
  );
  execFileSync("cmake", ["--build", build, "--target", "mujoco", "-j", "8"], {
    stdio: "inherit",
  });

  const packs = modelPacks(root);
  const linkFlags = [
    "-sALLOW_MEMORY_GROWTH=1",
    "-sINITIAL_MEMORY=33554432",
    "-sMAXIMUM_MEMORY=536870912",
    "-sSTACK_SIZE=1048576",
    "-sMODULARIZE=1",
    "-sEXPORT_ES6=1",
    "-sINVOKE_RUN=0",
    "-sEXPORTED_RUNTIME_METHODS=FS,HEAPU8",
    "-sEXPORTED_FUNCTIONS=_bakery_alloc,_bakery_free,_bakery_cell_command,_bakery_response_pointer,_bakery_response_length",
    "-sEXPORT_NAME=createBakeryModule",
  ];
  const rustFlags = [
    ...["target-feature=+simd128", "link-arg=-msimd128", "link-arg=-flto"],
    ...linkFlags.map((flag) => `link-arg=${flag}`),
  ]
    .flatMap((flag) => ["-C", flag])
    .concat(rustRemapFlags(root))
    .join("\x1f");
  execFileSync(
    "cargo",
    [
      "build",
      "--locked",
      "--release",
      "--bin",
      "bakery-native",
      "--target",
      "wasm32-unknown-emscripten",
      "--manifest-path",
      "crates/bakery-native/Cargo.toml",
    ],
    {
      cwd: root,
      env: {
        ...process.env,
        MUJOCO_DIR: source,
        MUJOCO_STATIC_DIR: join(build, "lib"),
        CARGO_TARGET_WASM32_UNKNOWN_EMSCRIPTEN_LINKER: "emcc",
        CARGO_ENCODED_RUSTFLAGS: rustFlags,
      },
      stdio: "inherit",
    },
  );

  const compiled = join(
    root,
    "crates/bakery-native/target/wasm32-unknown-emscripten/release",
  );
  mkdirSync(output);
  writeFileSync(
    join(output, "bakery-native.js"),
    readFileSync(join(compiled, "bakery-native.js"), "utf8").replace(
      /[ \t]+$/gm,
      "",
    ),
  );
  copyFileSync(
    join(compiled, "bakery_native.wasm"),
    join(output, "bakery_native.wasm"),
  );
  const files = {
    module: describeAsset(output, "bakery-native.js"),
    wasm: describeAsset(output, "bakery_native.wasm"),
  };
  writeFileSync(
    join(output, MODEL_INDEX_FILE),
    `${JSON.stringify(
      {
        format: MODEL_INDEX_FORMAT,
        core: "core",
        packs: packs.map(({ name, file, paths }) => ({ name, file, paths })),
      },
      null,
      2,
    )}\n`,
  );
  files.models = describeAsset(output, MODEL_INDEX_FILE);
  for (const pack of packs) {
    writeFileSync(join(output, pack.file), pack.bytes);
    files[`pack:${pack.name}`] = describeAsset(output, pack.file);
  }
  const identity = { schemaVersion: 2, files };
  const bundle = { id: digest(JSON.stringify(identity)), ...identity };
  writeFileSync(
    join(output, "bundle.json"),
    `${JSON.stringify(bundle, null, 2)}\n`,
  );
  writeFileSync(join(output, "package.json"), '{"type":"module"}\n');
  copyFileSync(join(source, "LICENSE"), join(output, "LICENSE"));
  copyFileSync(
    join(root, "scripts/bakery-robots/THIRD_PARTY_NOTICES"),
    join(output, "THIRD_PARTY_NOTICES"),
  );
  checkAssetSizes(output);
  const checked = refuseLocalPaths(
    output,
    localFolders(root, [source, staging, emsdk, output]),
  );
  console.log(`Browser controller: ${checked} files hold no local path.`);
  if (installPortal) {
    const portalPackage = join(
      root,
      "apps/portal/public/bakery-physics/bundles",
      bundle.id,
    );
    mkdirSync(portalPackage, { recursive: true });
    for (const file of [
      ...Object.values(files).map(({ file }) => file),
      "bundle.json",
      "package.json",
      "LICENSE",
      "THIRD_PARTY_NOTICES",
    ]) {
      installImmutable(join(output, file), join(portalPackage, file));
    }
    const descriptorPath = join(
      root,
      "packages/production-simulation/src/simulator/browser-physics-asset.ts",
    );
    await retainApplianceBuilds(root, bundle);
    execFileSync("pnpm", ["exec", "prettier", "--write", descriptorPath], {
      cwd: root,
      stdio: "inherit",
    });
    const relativeBundle = `apps/portal/public/bakery-physics/bundles/${bundle.id}`;
    if (uploadToR2) {
      execFileSync(
        process.execPath,
        [join(root, "scripts/repo-binaries.mjs"), "upload", relativeBundle],
        { cwd: root, stdio: "inherit" },
      );
    } else {
      console.log(
        `Upload the new runtime bundle to R2 before committing: node scripts/repo-binaries.mjs upload ${relativeBundle}`,
      );
    }
  }
  console.log(`Browser controller: ${output}`);
} finally {
  rmSync(staging, { recursive: true, force: true });
}

function digest(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function describeAsset(directory, file) {
  const bytes = readFileSync(join(directory, file));
  return { file, sha256: digest(bytes), byteLength: bytes.length };
}

function installImmutable(source, destination) {
  if (existsSync(destination)) {
    if (!readFileSync(source).equals(readFileSync(destination))) {
      throw new Error(
        `Refusing to replace retained bundle file: ${destination}`,
      );
    }
    return;
  }
  copyFileSync(source, destination);
}
