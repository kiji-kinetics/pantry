import type { Env } from "@kiji-kinetics/kernel/env";
import {
  boundedList,
  CODE_WORD,
  defineRead,
  ISO_TIME,
  isoTime,
  oneOf,
  orNull,
  RECORD_ID,
  writtenText,
  type ReadContext,
} from "@kiji-kinetics/operations/read";
import { chatScopeOf } from "@kiji-kinetics/operations/read-member";
import { findActiveOrganisationActorAtScope } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import { inboxServices } from "@kiji-kinetics/area-inbox-contract/server/inbox-services";
import { readRelatedCases } from "@kiji-kinetics/conversation/case-context-discovery/metadata";
import { parseCaseId } from "@kiji-kinetics/kernel/ids";
import { Type } from "typebox";
import { readCaseScreenObservations } from "../chat/case-screen-observations";

const PAGES = 40;
const GROUPS = 20;

/** What the agent of one Case had beside the messages: pages and other Cases. */
export const caseContextRead = defineRead({
  id: "case_context.read",
  title: { en: "Context of a Case", ja: "作業の文脈" },
  description:
    "Read what an agent had beside the messages of one Case: the Portal pages that went with the messages of a person, newest first, and the groups of Cases about the same matter with the state of each one (suggested, attached, rejected or detached). Give the caseId of agent_work_read or chat_read. groupId and relationId name one of them for related_case_review. It gives the name of a page and of its record, not the values. The lists are empty when nothing of the Case is open to this person.",
  words: {
    en: "what was on the screen, which page did the agent see, related Cases, Cases about the same matter, context of the agent, what did the agent know",
    ja: "画面に何が出ていた、エージェントが見たページ、関連する作業、同じ件の作業、エージェントの文脈、何を知っていた",
  },
  role: "admin",
  readers: "asker",
  input: Type.Object({ caseId: RECORD_ID }, { additionalProperties: false }),
  subject: ({ caseId }) => ({ type: "agent_work", id: caseId }),
  view: Type.Object({
    caseId: RECORD_ID,
    onScreen: Type.Object({
      ...boundedList(
        "pages",
        Type.Object({
          page: writtenText("pantry", 200),
          record: orNull(writtenText("outside", 200)),
          sentAt: ISO_TIME,
        }),
        PAGES,
      ),
    }),
    ...boundedList(
      "relatedCases",
      Type.Object({
        groupId: RECORD_ID,
        matter: CODE_WORD,
        state: oneOf(["open", "resolved"]),
        ...boundedList(
          "cases",
          Type.Object({
            /** The id that related_case_review takes. */
            relationId: RECORD_ID,
            caseId: RECORD_ID,
            state: oneOf(["suggested", "attached", "rejected", "detached"]),
          }),
          40,
        ),
      }),
      GROUPS,
    ),
  }),
  run: async (context: ReadContext<Env>, input) => {
    const { env, scope } = context;
    const reader = chatScopeOf(context);
    const caseId = parseCaseId(input.caseId);
    if (!caseId.ok) return { kind: "missing" };
    const [pages, organisation] = await Promise.all([
      readCaseScreenObservations(scope.database, reader, caseId.value),
      findActiveOrganisationActorAtScope({
        scope,
        namespace: env.ORGANISATION,
      }),
    ]);
    if (organisation === null) return { kind: "unavailable" };
    const related = await readRelatedCases(
      env,
      reader,
      organisation,
      caseId.value,
      inboxServices.use().verifyCaseContextSelection,
    );
    if (!related.ok) return { kind: "unavailable" };
    return {
      kind: "found",
      view: {
        caseId: caseId.value,
        onScreen: {
          pages: pages.map(({ page, record, sentAt }) => ({
            page,
            record,
            sentAt: isoTime(sentAt),
          })),
          more: false,
        },
        relatedCases: related.value.map((group) => ({
          groupId: group.caseContextCollectionId,
          matter: group.issueKind,
          state: group.lifecycle,
          cases: group.relationships.map(
            ({ relationshipId, caseId: other, kind }) => ({
              relationId: relationshipId,
              caseId: other,
              state: kind,
            }),
          ),
          more: false,
        })),
        more: false,
      },
    };
  },
});
