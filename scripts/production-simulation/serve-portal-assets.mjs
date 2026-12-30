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

const CODE = /\.(?:js|css)$/u;
const CODE_NAME = /[\w.~-]+\.(?:js|css)(?![\w-])/gu;
const NAMES_CODE = /\.(?:html|js|mjs|css)$/u;
const assets = join(dist, "assets");
const code = new Set(
  existsSync(assets)
    ? readdirSync(assets).filter((name) => CODE.test(name))
    : [],
);
let release = 0;
const releaseBodies = new Map();

function releaseName(name) {
  return code.has(name)
    ? name.replace(CODE, (extension) => `.r${release}${extension}`)
    : name;
}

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
  physicsFiles: {},
});
let served = empty();

function file(pathname) {
  let relative = decodeURIComponent(pathname);
  if (release > 0 && relative.startsWith("/assets/")) {
    const name = relative.slice("/assets/".length);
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
