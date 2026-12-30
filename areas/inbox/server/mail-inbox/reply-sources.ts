import { assertNever, isRecord, sha256Hex } from "@kiji-kinetics/std";
import type { EmailCommerceEvidence } from "./supplier-context";

export const MAX_REPLY_CITATIONS = 12;
const MAX_REPLY_SPAN_CHARS = 600;

export type EmailChatSource = Readonly<{
  integrationAccountId: string;
  resourceScope: string;
}>;

export type EmailChatContext = Readonly<{
  memory: readonly Readonly<{ memoryId: string; revision: number }>[];
  projects: readonly string[];
}>;

export type EmailReplySourceRecord =
  | Readonly<{
      kind: "memory";
      memoryId: string;
      revision: number;
      orderId?: never;
      purchaseRequestId?: never;
      supplierId?: never;
      evidence?: never;
      source?: never;
    }>
  | Readonly<{
      kind: "order";
      orderId: string;
      evidence: readonly EmailCommerceEvidence[];
      memoryId?: never;
      revision?: never;
      purchaseRequestId?: never;
      supplierId?: never;
      source?: never;
    }>
  | Readonly<{
      kind: "chat_order";
      orderId: string;
      revision: number;
      source: EmailChatSource;
      memoryId?: never;
      purchaseRequestId?: never;
      supplierId?: never;
      evidence?: never;
    }>
  | Readonly<{
      kind: "purchase_request";
      purchaseRequestId: string;
      supplierId: string;
      evidence: readonly EmailCommerceEvidence[];
      memoryId?: never;
      revision?: never;
      orderId?: never;
      source?: never;
    }>;

export type EmailReplyCitation = Readonly<{ source: string; text: string }>;

export type EmailReplySpan = Readonly<{
  start: number;
  end: number;
  digest: string;
  fingerprint: number;
}>;

export type EmailReplySource = Readonly<{
  number: number;
  record: EmailReplySourceRecord;
  spans: readonly EmailReplySpan[];
}>;

export type EmailReplySources = Readonly<{
  sources: readonly EmailReplySource[];
  dropped: number;
}>;

export const NO_REPLY_SOURCES: EmailReplySources = { sources: [], dropped: 0 };

export type LocatedReplySource = Readonly<{
  number: number;
  record: EmailReplySourceRecord;
  spans: readonly Readonly<{ start: number; end: number }>[];
}>;

export function replySourceReference(record: EmailReplySourceRecord): string {
  switch (record.kind) {
    case "memory":
      return `memory:${record.memoryId}`;
    case "order":
    case "chat_order":
      return `order:${record.orderId}`;
    case "purchase_request":
      return `purchase_request:${record.purchaseRequestId}`;
    default:
      return assertNever(record);
  }
}

export function parseReplyCitations(
  raw: unknown,
): Readonly<{ citations: readonly EmailReplyCitation[]; malformed: number }> {
  if (raw === undefined || raw === null) return { citations: [], malformed: 0 };
  if (!Array.isArray(raw)) return { citations: [], malformed: 1 };
  const citations: EmailReplyCitation[] = [];
  let malformed = 0;
  for (const entry of raw) {
    if (
      citations.length >= MAX_REPLY_CITATIONS ||
      !isRecord(entry) ||
      typeof entry.source !== "string" ||
      typeof entry.text !== "string"
    ) {
      malformed++;
      continue;
    }
    citations.push({ source: entry.source.trim(), text: entry.text.trim() });
  }
  return { citations, malformed };
}

export async function verifyReplySources(
  input: Readonly<{
    body: string;
    citations: readonly EmailReplyCitation[];
    malformed: number;
    reads: ReadonlyMap<string, EmailReplySourceRecord>;
  }>,
): Promise<EmailReplySources> {
  let dropped = input.malformed;
  const spans = new Map<string, EmailReplySpan[]>();
  for (const citation of input.citations) {
    const record = input.reads.get(citation.source);
    const start =
      citation.text.length === 0 || citation.text.length > MAX_REPLY_SPAN_CHARS
        ? -1
        : input.body.indexOf(citation.text);
    if (record === undefined || start < 0) {
      dropped++;
      continue;
    }
    const end = start + citation.text.length;
    const kept = spans.get(citation.source) ?? [];
    if (!kept.some((span) => span.start === start && span.end === end))
      kept.push({
        start,
        end,
        digest: await sha256Hex(citation.text),
        fingerprint: fingerprint(citation.text),
      });
    spans.set(citation.source, kept);
  }
  const cited = [...spans.entries()].flatMap(([reference, recorded]) => {
    const record = input.reads.get(reference);
    return record === undefined
      ? []
      : [{ record, spans: [...recorded].sort(byStart) }];
  });
  cited.sort((left, right) => firstStart(left.spans) - firstStart(right.spans));
  return {
    sources: cited.map((source, index) => ({ ...source, number: index + 1 })),
    dropped,
  };
}

export async function locateReplySources(
  body: string,
  sources: readonly EmailReplySource[],
): Promise<readonly LocatedReplySource[]> {
  const located: {
    record: EmailReplySourceRecord;
    spans: { start: number; end: number }[];
  }[] = [];
  for (const source of sources) {
    const spans: { start: number; end: number }[] = [];
    for (const span of source.spans) {
      const start = await findSpan(body, span);
      if (start !== null)
        spans.push({ start, end: start + (span.end - span.start) });
    }
    if (spans.length > 0)
      located.push({ record: source.record, spans: spans.sort(byStart) });
  }
  located.sort(
    (left, right) => firstStart(left.spans) - firstStart(right.spans),
  );
  return located.map((source, index) => ({ ...source, number: index + 1 }));
}

const FINGERPRINT_BASE = 31;

function fingerprint(text: string): number {
  let hash = 0;
  for (let index = 0; index < text.length; index++)
    hash = (Math.imul(hash, FINGERPRINT_BASE) + text.charCodeAt(index)) >>> 0;
  return hash;
}

async function findSpan(
  body: string,
  span: EmailReplySpan,
): Promise<number | null> {
  const length = span.end - span.start;
  if (length <= 0 || length > body.length) return null;
  const own = body.slice(span.start, span.end);
  if (
    own.length === length &&
    fingerprint(own) === span.fingerprint &&
    (await sha256Hex(own)) === span.digest
  )
    return span.start;
  let power = 1;
  for (let index = 1; index < length; index++)
    power = Math.imul(power, FINGERPRINT_BASE) >>> 0;
  let hash = fingerprint(body.slice(0, length));
  for (let start = 0; start + length <= body.length; start++) {
    if (start > 0) {
      const leaving = Math.imul(body.charCodeAt(start - 1), power) >>> 0;
      hash =
        (Math.imul((hash - leaving) >>> 0, FINGERPRINT_BASE) +
          body.charCodeAt(start + length - 1)) >>>
        0;
    }
    if (
      hash === span.fingerprint &&
      (await sha256Hex(body.slice(start, start + length))) === span.digest
    )
      return start;
  }
  return null;
}

function byStart(
  left: Readonly<{ start: number }>,
  right: Readonly<{ start: number }>,
): number {
  return left.start - right.start;
}

function firstStart(spans: readonly Readonly<{ start: number }>[]): number {
  return spans[0]?.start ?? Number.MAX_SAFE_INTEGER;
}
