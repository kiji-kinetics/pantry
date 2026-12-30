import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { lookup } from "node:dns/promises";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const ROOT = resolve(import.meta.dirname, "../..");
const OUT = join(ROOT, "output/otel-bottlenecks/containers.1.jsonl");
const REQUESTS = 10;
const PAGE = "https://example.com/";

const { address } = await lookup("example.com", { family: 4 });
const video = readFileSync(
  join(ROOT, "crates/workspace-executor/fixtures/keyframes-h264.mp4"),
);

const lines = [
  ...(await traced("message-link-fetch", 18_481, () => ({
    path: "/v1/fetch",
    contentType: "application/json",
    body: JSON.stringify({
      url: PAGE,
      address,
      deadlineAtUnixMs: Date.now() + 8_000,
      maxBytes: 1_048_576,
    }),
  }))),
  ...(await traced("workspace-executor", 18_482, () => ({
    path: "/v1/execute-envelope",
    contentType: "application/octet-stream",
    body: envelope(video),
  }))),
];
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, `${lines.join("\n")}\n`);
console.log(
  `${lines.length} traced requests in ${OUT}; a request with no traceparent printed no line`,
);

async function traced(service, port, request) {
  const child = spawn(join(ROOT, "target/release", service), {
    env: { LISTEN_ADDRESS: `127.0.0.1:${port}` },
    stdio: ["ignore", "pipe", "inherit"],
  });
  let printed = "";
  child.stdout.on("data", (chunk) => (printed += chunk));
  const lineCount = () => printed.split("\n").length - 1;
  const callers = [];
  try {
    await healthy(port);
    await post(port, request());
    for (let sent = 0; sent < REQUESTS; sent += 1) {
      const caller = {
        traceId: randomBytes(16).toString("hex"),
        spanId: randomBytes(8).toString("hex"),
      };
      await post(port, request(), {
        traceparent: `00-${caller.traceId}-${caller.spanId}-00`,
      });
      callers.push(caller);
    }
    for (let waited = 0; waited < 20 && lineCount() < REQUESTS; waited += 1)
      await delay(50);
  } finally {
    child.kill();
    await new Promise((ended) => child.once("exit", ended));
  }
  if (lineCount() !== REQUESTS)
    throw new Error(`${service} printed ${lineCount()} lines`);
  const spans = printed.trim().split("\n");
  for (const [index, { traceId, spanId }] of callers.entries()) {
    const request_ = JSON.parse(
      spans[index],
    ).resourceSpans[0].scopeSpans[0].spans.at(-1);
    if (request_.traceId !== traceId || request_.parentSpanId !== spanId)
      throw new Error(`${service} did not continue the trace of its caller`);
  }
  return spans;
}

async function post(port, { path, contentType, body }, headers = {}) {
  const response = await fetch(`http://127.0.0.1:${port}${path}`, {
    method: "POST",
    headers: { "content-type": contentType, ...headers },
    body,
  });
  const answer = await response.text();
  if (!response.ok) throw new Error(`${path}: ${answer}`);
}

async function healthy(port) {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    try {
      if ((await fetch(`http://127.0.0.1:${port}/health`)).ok) return;
    } catch {}
    await delay(100);
  }
  throw new Error(`No service listens on port ${port}`);
}

function envelope(attachment) {
  const json = Buffer.from(
    JSON.stringify({
      schemaVersion: "workspace_executor_preparation.v1",
      preparationId: "preparation_1",
      identity: {
        organisationId: "organisation_1",
        sessionId: "session_1",
        turnId: "turn_1",
        attachmentId: `att_${"a".repeat(32)}`,
        sourceSha256: createHash("sha256").update(attachment).digest("hex"),
        handlerRevision: "handler.v1",
      },
      limits: {
        maxInputBytes: 32_768_000,
        maxOutputBytes: 8_388_608,
        maxDurationMs: 30_000,
        maxFrames: 4,
      },
      deadlineAtUnixMs: Date.now() + 25_000,
      operation: {
        kind: "prepare_message_attachment",
        mediaClass: "video",
        mediaType: "video/mp4",
        byteLength: attachment.byteLength,
        maxTextChars: 1_000,
      },
    }),
  );
  const length = Buffer.alloc(8);
  length.writeBigUInt64BE(BigInt(json.byteLength));
  return Buffer.concat([length, json, attachment]);
}
