import type { CaseExecutionPage } from "@kiji-kinetics/control-api";
import type {
  ChatWork,
  ChatTimelineView,
} from "@kiji-kinetics/control-api/portal/chat";

const caseId = "case_trace_preview";
const sessionId = "session_trace_preview";
const turnId = "turn_trace_preview";

export function executionPreviewEnabled(): boolean {
  return (
    new URLSearchParams(window.location.search).get("scenario") ===
    "trace-execution"
  );
}

export function executionPreviewWork(): ChatWork {
  return {
    kind: "running",
    requestId: "preview_request",
    sessionId,
    turnId,
    expiresAt: Date.now() + 60_000,
  };
}

export function executionPreviewEvents(): readonly ChatTimelineView[] {
  if (!executionPreviewEnabled()) return [];
  return [
    {
      kind: "approval",
      eventId: "commerce-approval-event",
      sequence: 6,
      requestId: "preview_request",
      createdAt: 6,
      approval: {
        kind: "requested",
        approvalId: "approval_preview_refund",
        operation: "Cancel order A101",
        destination: "Connected commerce system",
        effect: "Full refund",
        expiresAt: 1792108800000,
        fields: { Order: "A101", Refund: "JPY 8400" },
        alwaysAllow: false,
      },
    },
    {
      kind: "receipt",
      eventId: "commerce-receipt-event",
      sequence: 7,
      requestId: "preview_request",
      createdAt: 7,
      receipt: {
        receiptId: "chat_receipt_preview_refund",
        state: "reconciliation_required",
        summary: "The provider did not confirm the refund outcome.",
      },
    },
  ];
}

/** The chat's Case, which the "Run details" link of a turn reads. */
export function previewExecutionResponse(url: URL): Response | null {
  if (!url.pathname.endsWith("/execution")) return null;
  if (!executionPreviewEnabled())
    return Response.json(
      { error: "case_execution_not_found" },
      { status: 404 },
    );
  const page: CaseExecutionPage = {
    caseId,
    basis: "preview-case",
    nextCursor: null,
    nodes: [],
    edges: [],
    limitations: [],
  };
  return Response.json({ ok: true, page });
}

export function executionPreviewStream(signal: AbortSignal | null): Response {
  return new Response(
    new ReadableStream<Uint8Array>({ start: startProgress.bind(null, signal) }),
    { headers: { "content-type": "application/x-ndjson" } },
  );
}
function startProgress(
  signal: AbortSignal | null,
  controller: ReadableStreamDefaultController<Uint8Array>,
): void {
  controller.enqueue(
    new TextEncoder().encode(
      JSON.stringify({
        kind: "progress",
        sequence: 1,
        label: "Inspecting shipment tools",
      }) + "\n",
    ),
  );
  signal?.addEventListener("abort", closeProgress.bind(null, controller), {
    once: true,
  });
}
function closeProgress(
  controller: ReadableStreamDefaultController<Uint8Array>,
): void {
  try {
    controller.close();
  } catch {
    /* The reader may already have cancelled. */
  }
}
