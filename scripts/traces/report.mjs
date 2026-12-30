import {
  createReadStream,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";

const ROOT = resolve(import.meta.dirname, "../..");
const RUNNER = "__VITEST_POOL_WORKERS_RUNNER_DURABLE_OBJECT__";
const MILLION = 1_000_000n;
const ACTOR_WORK = new Set(["agent.turn", "container.message_link_fetch"]);
const CODE_SPANS = new Set([
  "gateway.request",
  "authorization",
  "operation",
  "read",
  "agent.turn",
  "agent.prepare",
  "tool.call",
  "queue.publish",
  "queue.consume",
]);
const NO_WAITS = { d1: 0, object: 0, service: 0, other: 0 };
const globalTables = tablesOf("migrations-global");
const regionalTables = tablesOf("migrations-regional");

const folder = resolve(process.argv[2] ?? "output/otel-bottlenecks");
const files = readdirSync(folder)
  .filter((name) => /^(?!containers)[a-z0-9-]+\.\d+\.jsonl$/u.test(name))
  .sort();
const journeys = Map.groupBy(files, (name) => name.split(".")[0]);
const all = newTotal(files.length);
const report = { "all journeys": null };
for (const [journey, runs] of journeys) {
  const total = newTotal(runs.length);
  for (const file of runs) {
    const spans = await readSpans(join(folder, file));
    measureRun(spans, total);
    measureRun(spans, all);
  }
  report[journey] = summary(total);
}
report["all journeys"] = summary(all);
writeFileSync(join(folder, "report.json"), JSON.stringify(report, null, 2));
writeFileSync(join(folder, "report.md"), markdown(report));
console.log(markdown(report));

function newTotal(runs) {
  return { runs, components: new Map(), requests: new Map() };
}

async function readSpans(path) {
  const spans = new Map();
  for await (const line of createInterface({ input: createReadStream(path) }))
    for (const { resource, scopeSpans } of JSON.parse(line).resourceSpans)
      for (const { spans: received } of scopeSpans)
        for (const span of received) {
          const attributes = Object.fromEntries(
            span.attributes.map(({ key, value }) => [
              key,
              Object.values(value)[0],
            ]),
          );
          spans.set(`${span.traceId}:${span.spanId}`, {
            service: resource.attributes[0].value.stringValue,
            name: span.name,
            parentKey: `${span.traceId}:${span.parentSpanId}`,
            start: Number(BigInt(span.startTimeUnixNano) / MILLION),
            end: Number(BigInt(span.endTimeUnixNano) / MILLION),
            opened: Number(attributes["pantry.opened_sequence"]),
            closed: Number(attributes["pantry.closed_sequence"]),
            attributes,
            children: [],
          });
        }
  for (const span of spans.values()) {
    span.parent = spans.get(span.parentKey) ?? null;
    span.parent?.children.push(span);
  }
  return [...spans.values()];
}

function measureRun(spans, total) {
  for (const root of spans.filter(isRequest)) {
    const label = requestLabel(root);
    const seen = descendants(root);
    const { start, end } = waitedWindow(root, seen);
    const request = entry(total.requests, label, () => ({
      durations: [],
      calls: [],
      sequence: [],
      wholeSequence: [],
      spans: [],
    }));
    const times = exclusiveTimes(start, end, seen);
    request.durations.push(end - start - (times.get(RUNNER) ?? 0));
    times.delete(RUNNER);
    request.calls.push(countWaits(seen));
    request.spans.push(seen.filter(isProductionSpan).length);
    request.sequence.push(waitsInSequence(root, "to_answer"));
    request.wholeSequence.push(longestChain(seen));
    for (const span of seen) {
      const component = componentOf(span);
      if (component === null) continue;
      entry(total.components, component, newComponent).durations.push(
        span.end - span.start,
      );
    }
    for (const [component, time] of times)
      entry(total.components, component, newComponent).exclusive += time;
  }
}

function waitedWindow(root, seen) {
  const gateway = root.children.find(({ name }) => name === "gateway.request");
  const returned = root.attributes["pantry.returned_unix_nano"];
  const answered =
    gateway?.end ??
    (returned === undefined ? root.end : Number(BigInt(returned) / MILLION));
  const turns = seen.filter(({ name }) => name === "agent.turn");
  return {
    start: gateway?.start ?? root.start,
    end: Math.max(answered, ...turns.map(({ end }) => end)),
  };
}

function newComponent() {
  return { durations: [], exclusive: 0 };
}

function isRequest(span) {
  if (!span.name.startsWith("handler.")) return false;
  const entrypoint = span.attributes["cloudflare.entrypoint"];
  if (entrypoint === RUNNER) return false;
  if (
    ["handler.queue", "handler.alarm", "handler.scheduled"].includes(span.name)
  )
    return true;
  let above = span.parent;
  while (above !== null && !above.name.startsWith("handler."))
    above = above.parent;
  const fromOutside =
    above === null || above.attributes["cloudflare.entrypoint"] === RUNNER;
  return (
    fromOutside &&
    (entrypoint === undefined
      ? span.name === "handler.fetch"
      : doesActorWork(span))
  );
}

function doesActorWork(span) {
  return span.children.some(
    (child) =>
      ACTOR_WORK.has(child.name) ||
      (!isRunnerCall(child) && doesActorWork(child)),
  );
}

function requestLabel(root) {
  const { attributes } = root;
  switch (root.name) {
    case "handler.queue":
      return `queue ${attributes["cloudflare.queue.name"]}`;
    case "handler.alarm":
      return `alarm ${attributes["cloudflare.entrypoint"]}`;
    case "handler.scheduled":
      return "cron";
    default: {
      if (attributes["cloudflare.entrypoint"] !== undefined)
        return `Actor call ${attributes["cloudflare.entrypoint"]}`;
      const work = descendants(root).find(
        ({ name }) => name === "operation" || name === "read",
      );
      if (work !== undefined)
        return `${work.name} ${work.attributes["pantry.operation"]}`;
      const route = root.children.find(
        ({ name }) => name === "gateway.request",
      );
      return route === undefined
        ? `${root.service} ${attributes["http.request.method"]}`
        : `${attributes["http.request.method"]} ${route.attributes["http.route"]} ${pathShape(attributes["url.full"])}`;
    }
  }
}

function pathShape(url) {
  return new URL(url).pathname
    .split("/")
    .map((part) =>
      /\d|^.{25,}$/u.test(part) && !/^v\d$/u.test(part) ? "*" : part,
    )
    .join("/");
}

function descendants(root) {
  const found = [root];
  for (const span of found) found.push(...span.children.filter(isPartOfParent));
  return found;
}

function isPartOfParent(span) {
  return !isRequest(span) && !isRunnerCall(span);
}

function isRunnerCall(span) {
  return span.children.some(
    ({ attributes }) => attributes["cloudflare.entrypoint"] === RUNNER,
  );
}

function isProductionSpan({ name, attributes }) {
  return (
    name !== "durable_object_storage_exec" &&
    name !== "durable_object_storage_transaction" &&
    !(name === "fetch" && attributes["url.full"]?.startsWith("http://d1/"))
  );
}

function componentOf(span) {
  const { name, attributes, service } = span;
  if (isRunnerCall(span)) return RUNNER;
  if (name.startsWith("d1_")) return d1Component(attributes["db.query.text"]);
  if (name.startsWith("kv_")) return "KV";
  if (name.startsWith("r2_")) return "R2";
  if (name === "queue_send") return "Queue send";
  if (name.startsWith("durable_object_storage_"))
    return `SQLite of ${objectOf(span)}`;
  if (name === "durable_object_subrequest" || name === "jsRpcSession")
    return null;
  if (name === "fetch") return fetchComponent(span);
  if (name.startsWith("handler."))
    return attributes["cloudflare.entrypoint"] === undefined
      ? `Worker ${service}`
      : `${attributes["cloudflare.entrypoint"]}`;
  if (name === "model.call") return "Model call";
  if (name === "tool.call") return "Agent tool (code)";
  if (name === "agent.prepare") return "Agent turn: prepare";
  if (name === "agent.turn") return "Agent turn (code)";
  if (name === "authorization") return "Authorization (code)";
  if (name === "operation") return "Gate: operation (code)";
  if (name === "read") return "Gate: read (code)";
  if (name === "queue.publish" || name === "gateway.request") return null;
  if (name === "queue.consume") return null;
  if (name.startsWith("container.")) return `Container ${name.slice(10)}`;
  return `Other ${name}`;
}

function objectOf(span) {
  let above = span;
  while (above !== null && !above.name.startsWith("handler."))
    above = above.parent;
  return above?.attributes["cloudflare.entrypoint"] ?? "an object";
}

function d1Component(query) {
  const names = [
    ...(query ?? "").matchAll(
      /(?:from|join|into|update)\s+["`]?([a-z_0-9]+)/giu,
    ),
  ].map((match) => match[1]);
  if (names.some((name) => regionalTables.has(name) && !globalTables.has(name)))
    return "D1 regional";
  if (names.some((name) => globalTables.has(name) && !regionalTables.has(name)))
    return "D1 global";
  return "D1 (both databases have the table)";
}

function fetchComponent(span) {
  const url = span.attributes["url.full"];
  if (url === undefined) return "HTTP";
  const { hostname } = new URL(url);
  return hostname === "d1" ||
    span.children.some(({ name }) => name.startsWith("handler."))
    ? null
    : hostname.includes(".")
      ? `HTTP ${hostname}`
      : null;
}

function exclusiveTimes(start, end, seen) {
  const times = new Map();
  const working = [
    ...seen,
    ...seen.flatMap(({ children }) => children.filter(isRunnerCall)),
  ];
  const edges = [
    ...new Set(working.flatMap(({ start, end: stop }) => [start, stop])),
  ]
    .filter((at) => at > start && at < end)
    .sort((left, right) => left - right);
  edges.unshift(start);
  edges.push(end);
  for (let index = 1; index < edges.length; index += 1) {
    const [from, to] = [edges[index - 1], edges[index]];
    const open = (span) => span.start <= from && span.end >= to;
    const leaves = working.filter(
      (span) =>
        open(span) &&
        (isRunnerCall(span) ||
          !span.children.some((child) => open(child) && !isRequest(child))),
    );
    const calls = leaves.filter((span) => !isCode(span));
    const deepest = calls.length > 0 ? calls : leaves;
    for (const span of deepest) {
      const component = nearestComponent(span);
      times.set(
        component,
        (times.get(component) ?? 0) + (to - from) / deepest.length,
      );
    }
  }
  return times;
}

function isCode({ name }) {
  return name.startsWith("handler.") || CODE_SPANS.has(name);
}

function nearestComponent(span) {
  for (let above = span; above !== null; above = above.parent) {
    const component = componentOf(above);
    if (component !== null) return component;
  }
  return "Unknown";
}

function hopOf(span) {
  const { name } = span;
  if (name.startsWith("d1_")) return "d1";
  if (name === "durable_object_subrequest" || name === "jsRpcSession")
    return span.children.length === 0 ? null : "object";
  if (
    name === "fetch" &&
    span.children.some((child) => child.name.startsWith("handler."))
  )
    return "service";
  if (name.startsWith("kv_") || name.startsWith("r2_") || name === "queue_send")
    return "other";
  return null;
}

function countWaits(seen) {
  const count = { ...NO_WAITS };
  for (const span of seen) {
    const hop = hopOf(span);
    if (hop !== null) count[hop] += 1;
  }
  return count;
}

function waitsInSequence(span, until) {
  const returned =
    until === "to_end"
      ? undefined
      : span.attributes["pantry.returned_sequence"];
  const inside = hopsBelow(span).filter(
    ({ opened }) => returned === undefined || opened < Number(returned),
  );
  const ordered = inside.sort((left, right) => left.closed - right.closed);
  const best = [{ length: 0, waits: NO_WAITS }];
  for (const [index, hop] of ordered.entries()) {
    let before = index;
    while (before > 0 && ordered[before - 1].closed > hop.opened) before -= 1;
    const taken = added(best[before].waits, hop.waits);
    best.push(
      size(taken) > best[index].length
        ? { length: size(taken), waits: taken }
        : best[index],
    );
  }
  return best.at(-1).waits;
}

function longestChain(seen) {
  return seen
    .filter(({ name }) => name.startsWith("handler."))
    .map((invocation) => waitsInSequence(invocation, "to_end"))
    .reduce((longest, waits) =>
      size(waits) > size(longest) ? waits : longest,
    );
}

function hopsBelow(span) {
  const hops = [];
  for (const child of span.children) {
    if (!isPartOfParent(child)) continue;
    const kind = hopOf(child);
    if (kind === null) hops.push(...hopsBelow(child));
    else {
      const inside = child.children.find(({ name }) =>
        name.startsWith("handler."),
      );
      const below =
        inside === undefined ? NO_WAITS : waitsInSequence(inside, "to_answer");
      hops.push({
        opened: child.opened,
        closed: child.closed,
        waits: added(below, { ...NO_WAITS, [kind]: 1 }),
      });
    }
  }
  return hops;
}

function added(left, right) {
  return Object.fromEntries(
    Object.keys(NO_WAITS).map((kind) => [kind, left[kind] + right[kind]]),
  );
}

function size(waits) {
  return Object.values(waits).reduce((sum, count) => sum + count, 0);
}

function summary({ runs, components, requests }) {
  const total = [...components.values()].reduce(
    (sum, { exclusive }) => sum + exclusive,
    0,
  );
  return {
    runs,
    endToEndMs: Math.round(total),
    components: [...components]
      .map(([component, { durations, exclusive }]) => ({
        component,
        calls: durations.length,
        totalMs: sum(durations),
        medianMs: quantile(durations, 0.5),
        p95Ms: quantile(durations, 0.95),
        sharePercent: Math.round((1000 * exclusive) / total) / 10,
      }))
      .sort((left, right) => right.sharePercent - left.sharePercent),
    requests: [...requests]
      .map(
        ([request, { durations, calls, sequence, wholeSequence, spans }]) => ({
          request,
          count: durations.length,
          medianMs: quantile(durations, 0.5),
          p95Ms: quantile(durations, 0.95),
          totalMs: sum(durations),
          wholeD1InSequence: quantile(
            wholeSequence.map(({ d1 }) => d1),
            0.5,
          ),
          spans: quantile(spans, 0.5),
          d1Calls: quantile(
            calls.map(({ d1 }) => d1),
            0.5,
          ),
          d1InSequence: quantile(
            sequence.map(({ d1 }) => d1),
            0.5,
          ),
          objectsInSequence: quantile(
            sequence.map(({ object }) => object),
            0.5,
          ),
          servicesInSequence: quantile(
            sequence.map(({ service }) => service),
            0.5,
          ),
        }),
      )
      .sort((left, right) => right.totalMs - left.totalMs),
  };
}

function markdown(measured) {
  return Object.entries(measured)
    .map(
      ([journey, { runs, endToEndMs, components, requests }]) =>
        `## ${journey} (${runs} runs, ${endToEndMs} ms of requests)\n\n${table(
          ["Component", "Calls", "Total ms", "Median ms", "p95 ms", "Share"],
          components.map((row) => [
            row.component,
            row.calls,
            row.totalMs,
            row.medianMs,
            row.p95Ms,
            `${row.sharePercent}%`,
          ]),
        )}\n\n${table(
          [
            "Request",
            "Count",
            "Median ms",
            "p95 ms",
            "D1 calls",
            "D1 in sequence",
            "D1 in sequence to the end",
            "Objects in sequence",
            "Services in sequence",
            "Spans",
          ],
          requests
            .slice(0, 14)
            .map((row) => [
              row.request,
              row.count,
              row.medianMs,
              row.p95Ms,
              row.d1Calls,
              row.d1InSequence,
              row.wholeD1InSequence,
              row.objectsInSequence,
              row.servicesInSequence,
              row.spans,
            ]),
        )}\n`,
    )
    .join("\n");
}

function table(head, rows) {
  return [head, head.map(() => "---"), ...rows]
    .map((row) => `| ${row.join(" | ")} |`)
    .join("\n");
}

function sum(numbers) {
  return Math.round(numbers.reduce((total, number) => total + number, 0));
}

function quantile(numbers, share) {
  const sorted = numbers.toSorted((left, right) => left - right);
  return Math.round(
    sorted[Math.min(sorted.length - 1, Math.floor(share * sorted.length))] ?? 0,
  );
}

function entry(map, key, make) {
  if (!map.has(key)) map.set(key, make());
  return map.get(key);
}

function tablesOf(folderName) {
  const schema = readFileSync(
    join(ROOT, "workers/platform", folderName, "0001_current_schema.sql"),
    "utf8",
  );
  return new Set(
    [...schema.matchAll(/CREATE TABLE (?:IF NOT EXISTS )?["`]?(\w+)/giu)].map(
      (match) => match[1],
    ),
  );
}
