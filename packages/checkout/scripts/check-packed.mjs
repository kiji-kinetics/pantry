#!/usr/bin/env node
// Packs @kiji-kinetics/checkout as a publish would, and checks the packed files:
//
// - only the built files are in it, and nothing of the workspace is left to
//   install; React is the one peer, and it is optional;
// - no file names a Seams package or a package of the workspace;
// - `/client` and `/react` hold no server code and no script of a provider, and
//   `/server` holds no page code;
// - each entry loads, and a shop's TypeScript project compiles against it.
import { execFileSync, spawnSync } from "node:child_process";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const scratch = mkdtempSync(join(tmpdir(), "kiji-checkout-packed-"));
const problems = [];

/** What a file of an entry may not hold, and why. */
const PAGE_FORBIDDEN = [
  [/node:|\brequire\(/u, "a Node module"],
  [/x-commerce-signature|createCommerceServer|verifyWebhook/u, "server code"],
  [/authorization|idempotency-key/iu, "a call with a key"],
  [/js\.stripe\.com|komoju|STRIPE|clientSecret/u, "a provider's script"],
];
const SERVER_FORBIDDEN = [
  [/\bwindow\.|\bdocument\.|createElement/u, "page code"],
  [/js\.stripe\.com|komoju/u, "a provider's script"],
];

try {
  execFileSync("pnpm", ["pack", "--pack-destination", scratch], {
    cwd: root,
    stdio: ["ignore", "ignore", "inherit"],
  });
  const tarball = readdirSync(scratch).find((file) => file.endsWith(".tgz"));
  if (tarball === undefined) throw new Error("pnpm packed nothing");
  execFileSync("tar", ["-xzf", join(scratch, tarball), "-C", scratch]);
  const packed = join(scratch, "package");
  const files = readdirSync(packed, {
    recursive: true,
    withFileTypes: true,
  })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name).slice(packed.length + 1))
    .sort();
  for (const file of files)
    if (
      !/^(?:package\.json|README\.md|dist\/sdk\/[\w.-]+\.js|dist\/types\/[\w/.-]+\.d\.ts)$/u.test(
        file,
      )
    )
      problems.push(`${file} is in the package`);

  const manifest = JSON.parse(
    readFileSync(join(packed, "package.json"), "utf8"),
  );
  if (manifest.private === true) problems.push("the package is private");
  if (manifest.publishConfig?.access !== "public")
    problems.push("the package is not ready for a public publish");
  for (const field of ["dependencies", "optionalDependencies"])
    if (Object.keys(manifest[field] ?? {}).length > 0)
      problems.push(`${field} is not empty`);
  if (
    Object.keys(manifest.peerDependencies ?? {}).join() !== "react" ||
    manifest.peerDependenciesMeta?.react?.optional !== true
  )
    problems.push("react must be the one peer, and optional");
  const entries = Object.keys(manifest.exports ?? {}).sort();
  if (entries.join() !== "./client,./react,./server")
    problems.push(`the entries are ${entries.join(", ")}`);
  for (const [entry, paths] of Object.entries(manifest.exports ?? {}))
    for (const path of Object.values(paths))
      if (!files.includes(path.slice(2)))
        problems.push(`${entry} names ${path}, which is not in the package`);

  if (
    !/^"use client";/u.test(
      readFileSync(join(packed, "dist/sdk/react.js"), "utf8"),
    )
  )
    problems.push("/react does not say that it is for the browser");

  const read = (file) => readFileSync(join(packed, file), "utf8");
  for (const file of files) {
    if (file === "package.json") continue;
    const text = read(file);
    if (/@seams\b|seams-internal|workspace:/iu.test(text))
      problems.push(`${file} names a Seams package`);
    if (
      file !== "README.md" &&
      /@kiji-kinetics\/|\.\.\/\.\.\/(?:commerce|std|type-utils)/u.test(text)
    )
      problems.push(`${file} names a package of the workspace`);
    for (const [, specifier] of text.matchAll(
      /(?:\bfrom|\bimport)\s*\(?\s*["']([^"']+)["']/gu,
    ))
      if (file !== "README.md" && !specifier.startsWith("."))
        if (specifier !== "react" || !/react/u.test(file))
          problems.push(`${file} imports ${specifier}`);
  }
  // Each entry with the files that it imports.
  const closure = (file, seen = new Set()) => {
    if (seen.has(file)) return seen;
    seen.add(file);
    for (const [, specifier] of read(file).matchAll(
      /from\s*["']\.\/([^"']+)["']/gu,
    ))
      closure(`dist/sdk/${specifier}`, seen);
    return seen;
  };
  const reached = new Set();
  for (const [entry, forbidden] of [
    ["client", PAGE_FORBIDDEN],
    ["react", PAGE_FORBIDDEN],
    ["server", SERVER_FORBIDDEN],
  ])
    for (const file of closure(`dist/sdk/${entry}.js`)) {
      reached.add(file);
      for (const [pattern, what] of forbidden) {
        const found = pattern.exec(read(file));
        if (found !== null)
          problems.push(`/${entry} holds ${what} (${file}: ${found[0]})`);
      }
    }
  for (const file of files)
    if (file.endsWith(".js") && !reached.has(file))
      problems.push(`no entry imports ${file}`);

  // A shop that installed the package and React's types.
  const shop = join(scratch, "shop");
  mkdirSync(join(shop, "node_modules/@kiji-kinetics"), { recursive: true });
  mkdirSync(join(shop, "node_modules/@types"), { recursive: true });
  cpSync(packed, join(shop, "node_modules/@kiji-kinetics/checkout"), {
    recursive: true,
  });
  for (const name of ["react", "@types/react"])
    symlinkSync(
      join(root, "node_modules", name),
      join(shop, "node_modules", name),
    );
  writeFileSync(join(shop, "package.json"), '{"type":"module"}\n');
  writeFileSync(
    join(shop, "shop.ts"),
    `import { createCheckout, type CheckoutResult } from "@kiji-kinetics/checkout/client";
import { CheckoutHost } from "@kiji-kinetics/checkout/react";
import { createCommerceServer, verifyWebhook } from "@kiji-kinetics/checkout/server";

export const checkout = createCheckout({ merchantId: "m", storefrontId: "s" });
export const result: Promise<CheckoutResult> = checkout.open({ checkoutId: "c", token: "t", layout: "tabs", theme: { accent: "#b4532a" } });
export const host = CheckoutHost({ checkout, checkoutId: "c", token: "t" });
export const server = createCommerceServer({ merchantId: "m", apiKey: "uck_1_2" });
export const event = verifyWebhook({ body: "", headers: new Headers(), secret: "s" });
// @ts-expect-error The layout has three values.
checkout.open({ checkoutId: "c", token: "t", layout: "grid" });
// @ts-expect-error The card fields need an element.
checkout.headless({ checkoutId: "c", token: "t" }).mountCardFrame();
`,
  );
  for (const module of ["NodeNext", "ESNext"]) {
    writeFileSync(
      join(shop, "tsconfig.json"),
      JSON.stringify({
        compilerOptions: {
          strict: true,
          noEmit: true,
          skipLibCheck: false,
          target: "ES2022",
          lib: ["ES2023", "DOM", "DOM.Iterable"],
          module,
          moduleResolution: module === "ESNext" ? "Bundler" : "NodeNext",
          types: [],
        },
        include: ["shop.ts"],
      }),
    );
    const compiled = spawnSync(join(root, "node_modules/.bin/tsrs"), [], {
      cwd: shop,
      encoding: "utf8",
    });
    if (compiled.status !== 0)
      problems.push(
        `a shop with ${module} does not compile:\n${compiled.stdout}${compiled.stderr}`,
      );
  }
  const loaded = spawnSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `const client = await import("@kiji-kinetics/checkout/client");
const server = await import("@kiji-kinetics/checkout/server");
const react = await import("@kiji-kinetics/checkout/react");
if (typeof client.createCheckout !== "function" || typeof server.verifyWebhook !== "function" || typeof react.CheckoutHost !== "function") process.exit(1);`,
    ],
    { cwd: shop, encoding: "utf8" },
  );
  if (loaded.status !== 0)
    problems.push(`an entry does not load:\n${loaded.stderr}`);

  if (problems.length > 0) {
    console.error(`packed checkout: ${problems.length} problem(s)`);
    for (const problem of problems) console.error(`- ${problem}`);
    process.exitCode = 1;
  } else
    console.log(
      `packed checkout: ${files.length} files, 3 entries, no dependency; a shop compiles and loads it`,
    );
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
