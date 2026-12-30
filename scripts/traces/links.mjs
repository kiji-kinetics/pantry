import { deepStrictEqual, equal, match } from "node:assert/strict";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const ROOT = resolve(import.meta.dirname, "../..");
const PLATFORM = join(ROOT, "workers/platform");
const WAIT_COUNT_MAX = 100;
const COMPATIBILITY_DATE = "2026-07-07";
const require = createRequire(join(PLATFORM, "package.json"));
const { build } = require("esbuild");
const { Miniflare } = require("miniflare");

const IDENTITY = { traceId: "a".repeat(32), spanId: "b".repeat(16) };
const COMMAND = {
  organisationId: "organisation_trace_links",
  source: { kind: "case_entry", caseId: "case_trace_links", entryId: "e1" },
  sourceRevision: 1,
};

const RUNTIME = `
import { tracing as local } from "cloudflare:workers?runtime";
export * from "cloudflare:workers?runtime";
export const tracing = {
  enterSpan: (name, step) =>
    local.enterSpan(name, (span) =>
      step({
        get isTraced() { return span.isTraced; },
        setAttribute: (key, value) => span.setAttribute(key, value),
        spanContext: () => (${JSON.stringify(IDENTITY)}),
      }),
    ),
};`;

const WORKER = `
import { tracing } from "cloudflare:workers?runtime";
import {
  consumeTraced,
  containerHeaders,
  sendTraced,
  withSpan,
} from "@kiji-kinetics/kernel/observability";
import { createContextProjectionCommand } from "@kiji-kinetics/agent/context/projection/index";
import { parseIngressQueueMessage } from "@kiji-kinetics/surface-webhooks/server/ingress-queue";

export default {
  async fetch(request, env) {
    if (new URL(request.url).pathname === "/received")
      return Response.json(await env.RECEIVED.get("message", "json"));
    const sent = createContextProjectionCommand(${JSON.stringify(COMMAND)});
    await sendTraced(env, env.EVENT_Q, sent);
    const headers = await withSpan("container.message_link_fetch", {}, (span) =>
      containerHeaders(env, "application/json", span),
    );
    const traced = tracing.enterSpan("probe", (span) => span.isTraced);
    return Response.json({ sent, headers, traced });
  },
  async queue(batch, env) {
    for (const message of batch.messages)
      await consumeTraced(batch.queue, message, async (taken) =>
        env.RECEIVED.put("message", JSON.stringify({
          queued: message.body,
          parsed: parseIngressQueueMessage(taken.body),
        })),
      );
  },
};`;

const script = await bundle();
for (const links of [undefined, "off", "on"]) {
  const { sent, headers, traced, queued, parsed } = await run(links);
  equal(traced, true);
  if (links === "on") {
    const { traceparent, ...body } = queued;
    match(traceparent, /^00-a{32}-b{16}-00$/u);
    deepStrictEqual(body, sent);
    equal(headers.traceparent, traceparent);
  } else {
    deepStrictEqual(queued, sent);
    deepStrictEqual(headers, { "content-type": "application/json" });
  }
  deepStrictEqual(parsed, { ok: true, value: sent });
  console.log(
    `PANTRY_TRACE_LINKS ${links ?? "absent"}: queue body keys ${Object.keys(queued)}; container headers ${Object.keys(headers)}; the parser accepts the message`,
  );
}

async function bundle() {
  const built = await build({
    stdin: { contents: WORKER, resolveDir: PLATFORM, loader: "js" },
    bundle: true,
    write: false,
    format: "esm",
    target: "es2024",
    conditions: ["workerd", "worker", "browser"],
    external: ["node:*", "cloudflare:*"],
    logLevel: "error",
    plugins: [{ name: "span-identity", setup: giveSpanIdentity }],
  });
  return built.outputFiles[0].text;
}

function giveSpanIdentity(build) {
  build.onResolve({ filter: /^cloudflare:workers(\?runtime)?$/ }, ({ path }) =>
    path.endsWith("?runtime")
      ? { path: "cloudflare:workers", external: true }
      : { path, namespace: "span-identity" },
  );
  build.onLoad({ filter: /.*/, namespace: "span-identity" }, () => ({
    contents: RUNTIME,
  }));
}

async function run(links) {
  const worker = new Miniflare({
    workers: [
      {
        name: "pantry",
        modules: true,
        script,
        compatibilityDate: COMPATIBILITY_DATE,
        compatibilityFlags: ["nodejs_compat"],
        streamingTails: ["tail"],
        bindings: links === undefined ? {} : { PANTRY_TRACE_LINKS: links },
        kvNamespaces: ["RECEIVED"],
        queueProducers: { EVENT_Q: "pantry-events" },
        queueConsumers: { "pantry-events": { maxBatchTimeout: 0 } },
      },
      {
        name: "tail",
        modules: true,
        script: "export default { tailStream: () => () => {} };",
        compatibilityDate: COMPATIBILITY_DATE,
        compatibilityFlags: ["streaming_tail_worker", "experimental"],
      },
    ],
  });
  try {
    const sent = await (await worker.dispatchFetch("http://pantry/")).json();
    for (let waited = 0; waited < WAIT_COUNT_MAX; waited += 1) {
      const answer = await worker.dispatchFetch("http://pantry/received");
      const received = await answer.json();
      if (received !== null) return { ...sent, ...received };
      await delay(50);
    }
    throw new Error("The queue delivered no message");
  } finally {
    await worker.dispose();
  }
}
