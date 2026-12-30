const SPAN_BATCH_COUNT_MAX = 200;
const OPEN_SPAN_COUNT_MAX = 2_000;

const KEPT_ATTRIBUTES = new Set([
  "cloudflare.binding.name",
  "cloudflare.d1.response.rows_read",
  "cloudflare.d1.response.rows_written",
  "db.operation.batch.size",
  "db.query.text",
  "gen_ai.provider.name",
  "gen_ai.tool.name",
  "http.request.method",
  "http.response.status_code",
  "http.route",
  "jsrpc.method",
  "messaging.destination.name",
  "messaging.message.type",
  "url.full",
]);

export default {
  tailStream(onset, env) {
    const invocation = new Invocation(onset, env);
    return (event) => invocation.take(event);
  },
};

class Invocation {
  constructor(onset, env) {
    this.env = env;
    this.traceId = onset.spanContext.traceId;
    this.open = new Map();
    this.closed = [];
    this.sequence = 0;
    this.dropped = 0;
    const { event } = onset;
    this.rootId = event.spanId;
    this.open.set(event.spanId, {
      spanId: event.spanId,
      parentSpanId: onset.spanContext.spanId ?? "",
      name: `handler.${event.info?.type ?? "unknown"}`,
      start: nanos(onset.timestamp),
      attributes: {
        "faas.trigger": event.info?.type,
        "cloudflare.entrypoint": event.entrypoint,
        "cloudflare.execution_model": event.executionModel,
        "http.request.method": event.info?.method,
        "url.full": event.info?.url,
        "cloudflare.queue.name": event.info?.queueName,
        "cloudflare.queue.batch_size": event.info?.batchSize,
        "pantry.opened_sequence": this.sequence,
      },
    });
  }

  async take(message) {
    const { event, spanContext, timestamp } = message;
    switch (event.type) {
      case "spanOpen":
        if (this.open.size >= OPEN_SPAN_COUNT_MAX) {
          this.dropped += 1;
          return;
        }
        this.open.set(event.spanId, {
          spanId: event.spanId,
          parentSpanId: spanContext.spanId ?? "",
          name: event.name,
          start: nanos(timestamp),
          attributes: { "pantry.opened_sequence": (this.sequence += 1) },
        });
        return;
      case "attributes": {
        const span = this.open.get(spanContext.spanId);
        if (span === undefined) return;
        if (span.name === "durable_object_storage_exec") return;
        for (const { name, value } of event.info)
          if (KEPT_ATTRIBUTES.has(name) || name.startsWith("pantry."))
            span.attributes[name] = value;
        return;
      }
      case "spanClose":
        this.close(spanContext.spanId, timestamp, event.outcome);
        if (this.closed.length >= SPAN_BATCH_COUNT_MAX) await this.flush();
        return;
      case "return":
        Object.assign(this.open.get(this.rootId).attributes, {
          "pantry.returned_unix_nano": nanos(timestamp),
          "pantry.returned_sequence": (this.sequence += 1),
        });
        return;
      case "outcome":
        for (const spanId of [...this.open.keys()]) {
          this.close(
            spanId,
            timestamp,
            spanId === this.rootId ? event.outcome : "span_not_ended",
          );
          if (this.closed.length >= SPAN_BATCH_COUNT_MAX) await this.flush();
        }
        await this.flush();
        if (this.dropped > 0) console.warn(`${this.dropped} spans dropped`);
        return;
      default:
    }
  }

  close(spanId, timestamp, outcome) {
    const span = this.open.get(spanId);
    if (span === undefined) return;
    this.open.delete(spanId);
    span.attributes["pantry.closed_sequence"] = this.sequence += 1;
    if (this.closed.length >= SPAN_BATCH_COUNT_MAX) {
      this.dropped += 1;
      return;
    }
    this.closed.push({ ...span, end: nanos(timestamp), outcome });
  }

  async flush() {
    if (this.closed.length === 0) return;
    const spans = this.closed.splice(0).map((span) => ({
      traceId: this.traceId,
      spanId: span.spanId,
      parentSpanId: span.parentSpanId,
      name: span.name,
      kind: 1,
      startTimeUnixNano: span.start,
      endTimeUnixNano: span.end,
      attributes: Object.entries(span.attributes)
        .filter(([, value]) => value !== undefined)
        .map(([key, value]) => ({ key, value: otlpValue(value) })),
      status: { code: span.outcome === "ok" ? 0 : 2 },
    }));
    const response = await fetch(`${this.env.OTLP_ENDPOINT}/v1/traces`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        resourceSpans: [
          {
            resource: {
              attributes: [
                {
                  key: "service.name",
                  value: { stringValue: this.env.TRACED_SERVICE },
                },
              ],
            },
            scopeSpans: [{ scope: { name: "workerd" }, spans }],
          },
        ],
      }),
    });
    await response.text();
  }
}

function nanos(timestamp) {
  return `${new Date(timestamp).getTime()}000000`;
}

function otlpValue(value) {
  switch (typeof value) {
    case "boolean":
      return { boolValue: value };
    case "bigint":
      return { intValue: String(value) };
    case "number":
      return Number.isInteger(value)
        ? { intValue: String(value) }
        : { doubleValue: value };
    default:
      return { stringValue: String(value) };
  }
}
