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
