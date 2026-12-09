// Refactor 16 step 11: serves a built Portal (`pnpm portal:build`) as the
// Workers static assets of the Platform Worker serve it, for the visit
// journey (verify-engine-visits-browser.js).
//
//   node scripts/production-simulation/serve-portal-assets.mjs DIST PORT
//
// PORT 0 takes a free port; the first line names the origin.
//
// It applies the `_headers` file of DIST as the Workers static assets rules
// say: every rule whose path pattern matches the request adds its headers,
// and a header that a rule names replaces the default of the same name. The
// default is `Cache-Control: public, max-age=0, must-revalidate` and a
// strong ETag, so a cached file is revalidated (304) unless a rule makes it
// fresh. `/bakery-physics/*` comes from `apps/portal/public/bakery-physics`
// when DIST has no copy of it, because the build copies that folder as it is.
//
// The server counts what it sends. `GET /__served` returns the requests,
// the 304 answers and the body bytes, in all and under /bakery-physics/ (with
// each file there), since the last `POST /__served`, which sets them to zero.
//
// `POST /__release` models a deploy that changed every code file. Each .js
// and .css file under /assets/ gets a new name, and each file that names it
// names the new one, as a build renames a changed file and its importers.
// The name of the release before is then a missing file. `POST
// /__release?to=0` serves the files of DIST again, and `GET /__release`
// returns the number of the release.
//
// A missing file gets the Portal's HTML page with 200, also for a script or a
// style request (`not_found_handling: "single-page-application"`, measured on
// pantry.kiji.sh on 2026-12-07).
// This is a model of the asset server, not the asset server: it proves what
// the browser fetches under the rules, not that Cloudflare applies them.
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const [distArgument, portArgument] = process.argv.slice(2);
if (distArgument === undefined || portArgument === undefined)
  throw new Error("Usage: serve-portal-assets.mjs DIST PORT");
const dist = resolve(distArgument);
const port = Number(portArgument);
const physics = existsSync(join(dist, "bakery-physics"))
  ? join(dist, "bakery-physics")
  : join(root, "apps/portal/public/bakery-physics");

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".wasm": "application/wasm",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".glb": "model/gltf-binary",
  ".woff2": "font/woff2",
};

/** The `_headers` rules: a path pattern and the headers that it adds. */
function readRules(path) {
  if (!existsSync(path)) return [];
  const rules = [];
  for (const line of readFileSync(path, "utf8").split("\n")) {
    if (line.trim() === "" || line.trim().startsWith("#")) continue;
    if (!/^\s/u.test(line)) {
      const pattern = line.trim();
      const source = pattern
        .split("*")
        .map((part) => part.replace(/[.+?^${}()|[\]\\]/gu, "\\$&"))
        .join(".*");
      rules.push({ pattern, match: new RegExp(`^${source}$`, "u"), set: [] });
      continue;
    }
    const separator = line.indexOf(":");
    rules
      .at(-1)
      .set.push([
        line.slice(0, separator).trim().toLowerCase(),
        line.slice(separator + 1).trim(),
      ]);
  }
  return rules;
}

const rules = readRules(join(dist, "_headers"));
const etags = new Map();

/** The code files that a release renames, and the text that can name one. */
const CODE = /\.(?:js|css)$/u;
const CODE_NAME = /[\w.~-]+\.(?:js|css)(?![\w-])/gu;
const NAMES_CODE = /\.(?:html|js|mjs|css)$/u;
const assets = join(dist, "assets");
const code = new Set(
  existsSync(assets)
    ? readdirSync(assets).filter((name) => CODE.test(name))
    : [],
);
/** 0 serves DIST as it is; see `POST /__release` in the header. */
let release = 0;
const releaseBodies = new Map();

function releaseName(name) {
  return code.has(name)
    ? name.replace(CODE, (extension) => `.r${release}${extension}`)
    : name;
}

/** The bytes of a file of DIST in the current release. */
function body(path) {
  if (
    release === 0 ||
    !NAMES_CODE.test(path) ||
    path.startsWith(`${physics}${sep}`)
  )
    return readFileSync(path);
  const key = `${release}:${path}`;
  if (!releaseBodies.has(key))
    releaseBodies.set(
      key,
      Buffer.from(readFileSync(path, "utf8").replace(CODE_NAME, releaseName)),
    );
  return releaseBodies.get(key);
}
const empty = () => ({
  requests: 0,
  notModified: 0,
  bytes: 0,
  physicsRequests: 0,
  physicsBytes: 0,
  /** Each file under /bakery-physics/ that a request named: its body bytes. */
  physicsFiles: {},
});
let served = empty();

function file(pathname) {
  let relative = decodeURIComponent(pathname);
  if (release > 0 && relative.startsWith("/assets/")) {
    const name = relative.slice("/assets/".length);
    // The release renamed this file: its old name is a missing file.
    if (code.has(name)) return join(dist, "index.html");
    const source = name.replace(`.r${release}.`, ".");
    if (code.has(source)) relative = `/assets/${source}`;
  }
  const base = relative.startsWith("/bakery-physics/") ? physics : dist;
  const inner = relative.startsWith("/bakery-physics/")
    ? relative.slice("/bakery-physics".length)
    : relative;
  const path = normalize(join(base, inner));
  if (!path.startsWith(`${base}${sep}`) && path !== base) return null;
  if (existsSync(path) && statSync(path).isFile()) return path;
  if (existsSync(`${path}.html`)) return `${path}.html`;
  // `not_found_handling: "single-page-application"`.
  return join(dist, "index.html");
}

function etag(path) {
  const stamp = statSync(path).mtimeMs;
  const key = `${release}:${path}`;
  const known = etags.get(key);
  if (known?.stamp === stamp) return known.tag;
  const tag = `"${createHash("sha256").update(body(path)).digest("hex").slice(0, 32)}"`;
  etags.set(key, { stamp, tag });
  return tag;
}

const server = createServer((request, response) => {
  const url = new URL(request.url ?? "/", "http://localhost");
  if (url.pathname === "/__served") {
    if (request.method === "POST") served = empty();
    response.writeHead(200, {
      "content-type": "application/json",
      "cache-control": "no-store",
    });
    response.end(JSON.stringify(served));
    return;
  }
  if (url.pathname === "/__release") {
    if (request.method === "POST")
      release = Number(url.searchParams.get("to") ?? release + 1);
    response.writeHead(200, {
      "content-type": "application/json",
      "cache-control": "no-store",
    });
    response.end(JSON.stringify({ release }));
    return;
  }
  const path = file(url.pathname);
  served.requests += 1;
  if (url.pathname.startsWith("/bakery-physics/")) served.physicsRequests += 1;
  if (path === null) {
    response.writeHead(404);
    response.end();
    return;
  }
  const headers = new Map([
    ["content-type", TYPES[extname(path)] ?? "application/octet-stream"],
    ["cache-control", "public, max-age=0, must-revalidate"],
    ["etag", etag(path)],
  ]);
  for (const rule of rules)
    if (rule.match.test(url.pathname))
      for (const [name, value] of rule.set) headers.set(name, value);
  if (request.headers["if-none-match"] === headers.get("etag")) {
    served.notModified += 1;
    if (url.pathname.startsWith("/bakery-physics/"))
      served.physicsFiles[url.pathname] ??= 0;
    response.writeHead(304, Object.fromEntries(headers));
    response.end();
    return;
  }
  const bytes = body(path);
  served.bytes += bytes.length;
  if (url.pathname.startsWith("/bakery-physics/")) {
    served.physicsBytes += bytes.length;
    served.physicsFiles[url.pathname] =
      (served.physicsFiles[url.pathname] ?? 0) + bytes.length;
  }
  headers.set("content-length", String(bytes.length));
  response.writeHead(200, Object.fromEntries(headers));
  response.end(bytes);
});
server.listen(port, "127.0.0.1", () =>
  console.log(`Serving ${dist} on http://127.0.0.1:${server.address().port}`),
);
