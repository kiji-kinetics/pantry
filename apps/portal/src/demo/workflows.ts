import { parseRunSnapshot } from "@kiji-kinetics/bakery-model/bakery-run-snapshot";
import {
  isRunSnapshotId,
  type RunSnapshotSummary,
} from "@kiji-kinetics/kitchen-control-api/saved-runs";
import {
  parseWorkflowDocument,
  type BakeryWorkflowDocument,
} from "@kiji-kinetics/bakery-workflow";
import { draftSeed } from "@kiji-kinetics/bakery-workflow/draft";
import { isRecord } from "@kiji-kinetics/std";
import { defineMessages } from "@kiji-kinetics/std/language";
import { WorkflowDraftDoc } from "@kiji-kinetics/workflow-canvas-crdt/draft";
import {
  encodeDraftServerMessage,
  parseDraftClientMessage,
  type DraftParticipant,
} from "@kiji-kinetics/workflow-canvas-crdt/draft-protocol";

import { ok, refused, type DemoArea } from "./answers";
import { demoText } from "./language";
import { documentRoom, type Room } from "./rooms";

/*
 * The recipe workflows of the Simulator. The first open of a recipe applies
 * its compiled workflow as revision 1, as in a new shop. The tab keeps each
 * revision and one shared draft for it, so the Workflow shows its graph and a
 * person can edit, run and apply a draft. A reload starts again.
 */
type Applied = Readonly<{
  document: BakeryWorkflowDocument;
  digest: string;
  revision: number;
  draft: WorkflowDraftDoc;
}>;

const applied = new Map<string, Applied>();

type DemoSavedRun = Readonly<{
  summary: RunSnapshotSummary;
  content: string;
}>;
const savedRuns = new Map<string, DemoSavedRun>();
const savedArtifacts = new Map<string, string>();
const RUN_ID = "[a-f0-9]{64}";
const RUN_ITEM = new RegExp(`^\\/bakery\\/runs\\/(${RUN_ID})$`, "u");
const RUN_PREPARED = new RegExp(
  `^\\/bakery\\/runs\\/prepared\\/(${RUN_ID})$`,
  "u",
);
const RUN_STAGED_ARTIFACT = new RegExp(
  `^\\/bakery\\/runs\\/prepared\\/(${RUN_ID})\\/artifacts\\/(${RUN_ID})$`,
  "u",
);
const RUN_PUBLISHED_ARTIFACT = new RegExp(
  `^\\/bakery\\/runs\\/(${RUN_ID})\\/artifacts\\/(${RUN_ID})$`,
  "u",
);

function byteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

function handleDemoRuns(
  method: string,
  path: string,
  body: unknown,
): ReturnType<DemoArea> {
  if (path === "/bakery/runs" && method === "GET") {
    return ok({
      snapshots: [...savedRuns.values()].map((entry) => entry.summary),
      nextCursor: null,
    });
  }
  if (path === "/bakery/runs" && method === "POST") {
    if (!isRecord(body) || !isRunSnapshotId(body.expectedId))
      return refused("bakery_run_invalid", TEXT.invalid, 422);
    const snapshot = parseRunSnapshot({
      name: body.name,
      document: body.document,
    });
    if (snapshot === null)
      return refused("bakery_run_invalid", TEXT.invalid, 422);
    const existing = savedRuns.get(body.expectedId);
    if (existing !== undefined) return ok({ snapshot: existing.summary });
    const summary: RunSnapshotSummary = {
      id: body.expectedId,
      name: snapshot.name,
      kind: snapshot.kind,
      savedAt: new Date().toISOString(),
      bytes: byteLength(snapshot.content),
    };
    savedRuns.set(summary.id, { summary, content: snapshot.content });
    return { status: 201, body: { ok: true, snapshot: summary } };
  }
  const runMatch = RUN_ITEM.exec(path);
  if (runMatch?.[1] !== undefined && method === "GET") {
    const stored = savedRuns.get(runMatch[1]);
    return stored === undefined
      ? refused("bakery_run_not_found", TEXT.noWorkflow, 404)
      : { status: 200, body: JSON.parse(stored.content) as unknown };
  }
  const preparedMatch = RUN_PREPARED.exec(path);
  if (preparedMatch?.[1] !== undefined && method === "POST") {
    const id = preparedMatch[1];
    const missing: string[] = [];
    if (
      isRecord(body) &&
      isRecord(body.document) &&
      isRecord(body.document.document) &&
      Array.isArray(body.document.document.artifacts)
    ) {
      for (const entry of body.document.document.artifacts) {
        if (
          isRecord(entry) &&
          typeof entry.digest === "string" &&
          !savedArtifacts.has(entry.digest)
        )
          missing.push(entry.digest);
      }
    }
    return ok({ id, missing });
  }
  const stagedMatch = RUN_STAGED_ARTIFACT.exec(path);
  if (stagedMatch?.[2] !== undefined && method === "POST") {
    const digest = stagedMatch[2];
    if (!isRecord(body) || typeof body.content !== "string")
      return refused("bakery_run_invalid", TEXT.invalid, 422);
    savedArtifacts.set(digest, body.content);
    return ok({ digest, byteLength: byteLength(body.content) });
  }
  const publishedMatch = RUN_PUBLISHED_ARTIFACT.exec(path);
  if (publishedMatch?.[2] !== undefined && method === "GET") {
    const digest = publishedMatch[2];
    const content = savedArtifacts.get(digest);
    return content === undefined
      ? refused("bakery_run_not_found", TEXT.noWorkflow, 404)
      : ok({ digest, content });
  }
  return null;
}

const TEXT = demoText(
  defineMessages({
    en: {
      noWorkflow: "No workflow.",
      invalid: "The workflow is invalid.",
      stale: "Someone applied a newer revision.",
      tooLarge: "The workflow is too large.",
    },
    ja: {
      noWorkflow: "ワークフローがありません。",
      invalid: "ワークフローが正しくありません。",
      stale: "別の人が新しい版を適用しました。",
      tooLarge: "ワークフローが大きすぎます。",
    },
  }),
);

const WORKFLOW = /^\/bakery\/workflows\/([^/]+)(\/.*)?$/u;

function apply(workflowId: string, body: unknown): ReturnType<DemoArea> {
  const current = applied.get(workflowId);
  if (!isRecord(body)) return refused("invalid_request", TEXT.noWorkflow, 400);
  const parsed = parseWorkflowDocument(body.document);
  if (!parsed.ok) return refused("bakery_workflow_invalid", TEXT.invalid, 400);
  if ((body.baseDigest ?? null) !== (current?.digest ?? null))
    return refused("bakery_workflow_stale", TEXT.stale);
  const draft = WorkflowDraftDoc.create(draftSeed(parsed.value));
  if (!draft.ok) return refused("bakery_workflow_invalid", TEXT.tooLarge, 400);
  const revision = (current?.revision ?? 0) + 1;
  const receipt = { digest: `demo-${workflowId}-${revision}`, revision };
  applied.set(workflowId, {
    document: parsed.value,
    ...receipt,
    draft: draft.value,
  });
  return ok({ receipt });
}

export const workflowsArea: DemoArea = ({ method, path, body }) => {
  const runs = handleDemoRuns(method, path, body);
  if (runs !== null) return runs;
  const match = WORKFLOW.exec(path);
  if (match === null || match[1] === undefined) return null;
  const workflowId = decodeURIComponent(match[1]);
  const current = applied.get(workflowId);
  switch (`${method} ${match[2] ?? ""}`) {
    case "GET ":
      return ok({
        current:
          current === undefined
            ? null
            : {
                document: current.document,
                receipt: { digest: current.digest, revision: current.revision },
              },
        proposals: [],
        replaced: null,
      });
    case "POST /apply":
      return apply(workflowId, body);
    // The agent of the demo proposes no change, so nobody reads the findings.
    case "POST /findings":
      return ok({});
    default:
      return null;
  }
};

/** The draft room of an applied workflow, or none. */
export function workflowRoom(
  path: string,
  participant: () => DraftParticipant,
): Room | null {
  const workflowId = /\/bakery\/workflows\/([^/]+)\/socket$/u.exec(path)?.[1];
  const current =
    workflowId === undefined
      ? undefined
      : applied.get(decodeURIComponent(workflowId));
  return current === undefined
    ? null
    : documentRoom({
        document: current.draft,
        revision: current.revision,
        parse: parseDraftClientMessage,
        encode: encodeDraftServerMessage,
        presence: () =>
          encodeDraftServerMessage({
            kind: "presence_changed",
            participants: [participant()],
          }),
      });
}
