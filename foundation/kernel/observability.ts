import { tracing } from "cloudflare:workers";

import type { Env } from "./env";
import type { RequestId } from "./ids";
import { isolateLocation } from "./isolate-location";

type TraceFields = {
  requestId: RequestId;
} & Record<string, unknown>;

export function traceLog(event: string, fields: TraceFields): void {
  console.log(JSON.stringify(traceRecord("info", event, fields)));
}

export function traceWarn(event: string, fields: TraceFields): void {
  console.warn(JSON.stringify(traceRecord("warn", event, fields)));
}

function traceRecord(
  level: "info" | "warn",
  event: string,
  fields: TraceFields,
): Record<string, unknown> {
  const colo = isolateLocation();
  return {
    level,
    event,
    at: Date.now(),
    request_id: fields.requestId,
    // Where the record was written. Absent until the isolate has read it.
    ...(colo === null ? {} : { colo }),
    ...fields,
  };
}

type SpanName =
  | "gateway.request"
  | "authorization"
  | "operation"
  | "read"
  | "agent.turn"
  | "agent.prepare"
  | "model.call"
  | "tool.call"
  | "container.message_link_fetch"
  | "container.workspace_executor"
  | "queue.publish"
  | "queue.consume";

type SpanAttributes = Readonly<{
  "http.route"?: string;
  "http.response.status_code"?: number;
  "pantry.role"?: string;
  "pantry.operation"?: string;
  "pantry.outcome"?: string;
  "pantry.phase"?: string;
  "gen_ai.provider.name"?: string;
  "gen_ai.tool.name"?: string;
  "messaging.destination.name"?: string;
  "messaging.message.type"?: string;
  "pantry.link"?: string;
}>;

type OpenSpan = Readonly<{
  note(attributes: SpanAttributes): void;
  link(env: TraceLinkEnv): string | null;
}>;

export type TraceLinkEnv = Pick<Env, "PANTRY_TRACE_LINKS">;

export function withSpan<Value>(
  name: SpanName,
  attributes: SpanAttributes,
  step: (span: OpenSpan) => Value | Promise<Value>,
): Promise<Value> {
  return tracing.enterSpan(name, async (span) => {
    const open: OpenSpan = {
      note: (noted) => annotate(span, noted),
      link: (env) => linkOf(env, span),
    };
    open.note(attributes);
    try {
      return await step(open);
    } catch (error) {
      open.note({ "pantry.outcome": "threw" });
      throw error;
    }
  });
}

type PlatformSpan = Parameters<Parameters<typeof tracing.enterSpan>[1]>[0];

function annotate(span: PlatformSpan, attributes: SpanAttributes): void {
  if (!span.isTraced) return;
  for (const [key, value] of Object.entries(attributes))
    span.setAttribute(key, value);
}

function linkOf(
  env: TraceLinkEnv,
  span: PlatformSpan & {
    spanContext?: () => { readonly traceId: string; readonly spanId: string };
  },
): string | null {
  if (env.PANTRY_TRACE_LINKS !== "on") return null;
  const identity = span.spanContext?.();
  if (identity === undefined || /^0*$/u.test(identity.traceId)) return null;
  const link = `00-${identity.traceId}-${identity.spanId}-${SAMPLING_UNKNOWN}`;
  annotate(span, { "pantry.link": link });
  return link;
}

export function containerHeaders(
  env: TraceLinkEnv,
  contentType: string,
  span: OpenSpan,
): Record<string, string> {
  const link = span.link(env);
  return {
    "content-type": contentType,
    ...(link === null ? {} : { traceparent: link }),
  };
}

const SAMPLING_UNKNOWN = "00";
const TRACEPARENT = /^00-[0-9a-f]{32}-[0-9a-f]{16}-[0-9a-f]{2}$/u;
const QUEUE_LINK = "traceparent";

export async function sendTraced<Body extends { readonly type: string }>(
  env: TraceLinkEnv,
  queue: Pick<Queue<Body>, "send">,
  body: Body,
  options?: QueueSendOptions,
): Promise<void> {
  await withSpan(
    "queue.publish",
    { "messaging.message.type": body.type },
    async (span) => {
      const link = span.link(env);
      await queue.send(
        link === null ? body : { ...body, [QUEUE_LINK]: link },
        options,
      );
    },
  );
}

export function consumeTraced<Value>(
  queue: string,
  message: Message<unknown>,
  handle: (message: Message<unknown>) => Promise<Value>,
): Promise<Value> {
  const { body, link } = withoutLink(message.body);
  return withSpan(
    "queue.consume",
    {
      "messaging.destination.name": queue,
      ...(link === null ? {} : { "pantry.link": link }),
    },
    () =>
      handle(
        body === message.body
          ? message
          : {
              id: message.id,
              timestamp: message.timestamp,
              attempts: message.attempts,
              body,
              ack: () => message.ack(),
              retry: (options) => message.retry(options),
            },
      ),
  );
}

function withoutLink(body: unknown): {
  readonly body: unknown;
  readonly link: string | null;
} {
  if (typeof body !== "object" || body === null || !(QUEUE_LINK in body))
    return { body, link: null };
  const { [QUEUE_LINK]: link, ...rest } = body;
  return {
    body: rest,
    link: typeof link === "string" && TRACEPARENT.test(link) ? link : null,
  };
}
