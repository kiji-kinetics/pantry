// The reader of the large files in workerd: a job of this repository reads a
// file, and every other request is refused. GitHub is a fake that only answers
// with its public keys; the Worker checks each token itself.
//
//   node scripts/repo-files/journey.mjs
//
// It writes output/repo-files-journey.json.
import { generateKeyPairSync, createHash, createHmac, sign } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ORIGIN } from "./origin.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "../..");
const fromPlatform = createRequire(join(root, "workers/platform/package.json"));
const fromWrangler = createRequire(fromPlatform.resolve("wrangler"));
const { Miniflare } = fromWrangler("miniflare");
const bundle = await fromWrangler("esbuild").build({
  entryPoints: [join(here, "worker.mjs")],
  bundle: true,
  format: "esm",
  write: false,
});

const github = generateKeyPairSync("rsa", { modulusLength: 2048 });
const stranger = generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwks = {
  keys: [{ ...github.publicKey.export({ format: "jwk" }), kid: "key-1" }],
};
let jwksReads = 0;
let githubAnswers = true;

const content = Buffer.from("one large file");
const hash = createHash("sha256").update(content).digest("hex");
const absent = createHash("sha256").update("absent").digest("hex");

const start = () =>
  new Miniflare({
    modules: true,
    script: bundle.outputFiles[0].text,
    compatibilityDate: "2026-07-07",
    r2Buckets: ["FILES"],
    outboundService: () => {
      jwksReads += 1;
      return githubAnswers
        ? Response.json(jwks)
        : new Response("down", { status: 503 });
    },
  });

const encode = (value) =>
  Buffer.from(JSON.stringify(value)).toString("base64url");
const now = () => Math.floor(Date.now() / 1000);
const claims = (changes = {}) => ({
  iss: "https://token.actions.githubusercontent.com",
  aud: ORIGIN,
  repository: "kiji-kinetics/pantry",
  repository_id: "1462523488",
  repository_owner_id: "358632792",
  nbf: now() - 10,
  iat: now() - 10,
  exp: now() + 300,
  ...changes,
});
function token(changes, { header = {}, key = github.privateKey } = {}) {
  const body = `${encode({ alg: "RS256", kid: "key-1", typ: "JWT", ...header })}.${encode(claims(changes))}`;
  return `${body}.${sign("RSA-SHA256", Buffer.from(body), key).toString("base64url")}`;
}
const good = () => token();

const results = [];
async function expectStatus(name, worker, want, path, init) {
  const response = await worker.dispatchFetch(`${ORIGIN}${path}`, init);
  const body = Buffer.from(await response.arrayBuffer());
  const pass =
    response.status === want &&
    (want === 200 ? body.equals(content) : body.length === 0);
  results.push({ name, want, got: response.status, pass });
}
const as = (value, method = "GET") => ({
  method,
  headers: { authorization: `Bearer ${value}` },
});
const file = `/sha256/${hash}`;

const worker = start();
await (await worker.getR2Bucket("FILES")).put(`sha256/${hash}`, content);
await (await worker.getR2Bucket("FILES")).put("private/other", content);

await expectStatus(
  "a job of this repository reads a file",
  worker,
  200,
  file,
  as(good()),
);
await expectStatus("a second read", worker, 200, file, as(good()));
const readsForTwoFiles = jwksReads;
await expectStatus(
  "a file that does not exist",
  worker,
  404,
  `/sha256/${absent}`,
  as(good()),
);
await expectStatus("no token", worker, 401, file);
await expectStatus(
  "another repository of the organisation",
  worker,
  401,
  file,
  as(token({ repository_id: "1" })),
);
await expectStatus(
  "the same repository id of another owner",
  worker,
  401,
  file,
  as(token({ repository_owner_id: "1" })),
);
await expectStatus(
  "a name without the ids",
  worker,
  401,
  file,
  as(token({ repository_id: undefined, repository_owner_id: undefined })),
);
await expectStatus(
  "a token for another audience",
  worker,
  401,
  file,
  as(token({ aud: "https://github.com/kiji-kinetics" })),
);
await expectStatus(
  "a list of audiences",
  worker,
  401,
  file,
  as(token({ aud: [ORIGIN] })),
);
await expectStatus(
  "another issuer",
  worker,
  401,
  file,
  as(token({ iss: "https://example.com" })),
);
await expectStatus(
  "an expired token",
  worker,
  401,
  file,
  as(token({ exp: now() - 1 })),
);
await expectStatus(
  "a token without an end",
  worker,
  401,
  file,
  as(token({ exp: undefined })),
);
await expectStatus(
  "a token that is not valid yet",
  worker,
  401,
  file,
  as(token({ nbf: now() + 600 })),
);
await expectStatus(
  "a signature of another key",
  worker,
  401,
  file,
  as(token({}, { key: stranger.privateKey })),
);
await expectStatus(
  "an unknown key id",
  worker,
  401,
  file,
  as(token({}, { header: { kid: "key-2" } })),
);
await expectStatus(
  "no algorithm",
  worker,
  401,
  file,
  as(`${encode({ alg: "none", kid: "key-1" })}.${encode(claims())}.`),
);
{
  const body = `${encode({ alg: "HS256", kid: "key-1" })}.${encode(claims())}`;
  const secret = github.publicKey.export({ format: "pem", type: "spki" });
  await expectStatus(
    "a symmetric signature with the public key",
    worker,
    401,
    file,
    as(
      `${body}.${createHmac("sha256", secret).update(body).digest("base64url")}`,
    ),
  );
}
{
  const [head, , signature] = good().split(".");
  await expectStatus(
    "changed claims under a real signature",
    worker,
    401,
    file,
    as(`${head}.${encode(claims({ run_id: "2" }))}.${signature}`),
  );
}
await expectStatus("text that is no token", worker, 401, file, as("a.b.c"));
await expectStatus("a write", worker, 405, file, {
  ...as(good(), "PUT"),
  body: "x",
});
await expectStatus("a delete", worker, 405, file, as(good(), "DELETE"));
await expectStatus("a list of the bucket", worker, 404, "/", as(good()));
await expectStatus(
  "a key outside sha256/",
  worker,
  404,
  "/private/other",
  as(good()),
);
await expectStatus(
  "a key behind two dots",
  worker,
  404,
  "/sha256/../private/other",
  as(good()),
);
results.push({
  name: "two files need one read of the GitHub keys",
  want: 1,
  got: readsForTwoFiles,
  pass: readsForTwoFiles === 1,
});
results.push({
  name: "strange key ids do not read the GitHub keys again and again",
  want: 1,
  got: jwksReads,
  pass: jwksReads === 1,
});
await worker.dispose();

githubAnswers = false;
const cold = start();
await (await cold.getR2Bucket("FILES")).put(`sha256/${hash}`, content);
await expectStatus("GitHub does not answer", cold, 503, file, as(good()));
await cold.dispose();

mkdirSync(join(root, "output"), { recursive: true });
writeFileSync(
  join(root, "output/repo-files-journey.json"),
  `${JSON.stringify({ results }, null, 2)}\n`,
);
for (const { name, want, got, pass } of results)
  console.log(
    `${pass ? "ok    " : "FAILED"} ${name} (${got}, expected ${want})`,
  );
if (results.some(({ pass }) => !pass)) process.exit(1);
console.log(`repo files: ${results.length} checks passed`);
