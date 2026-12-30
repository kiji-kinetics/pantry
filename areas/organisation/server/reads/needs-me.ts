import { isStaffDraft } from "@kiji-kinetics/area-organisation-contract/server/operator-drafts";
import type { Env } from "@kiji-kinetics/kernel/env";
import { needsMe, type NeedsMePart } from "@kiji-kinetics/operations/needs-me";
import {
  roleMayConfigure,
  roleMayOperate,
} from "@kiji-kinetics/tenancy/data/control-plane";
import { listPendingOperatorDraftsOf } from "../data/operator-configuration-draft";

const CARDS = 20;

export const cardsNeedMe: readonly NeedsMePart<Env>[] = [
  {
    id: "card_draft",
    role: "viewer",
    readers: "asker",
    run: async ({ scope, member, now }) => {
      const drafts = await listPendingOperatorDraftsOf({
        db: scope.database,
        organisationId: scope.organisationId,
        actorUserId: member.userId,
        now,
        limit: CARDS,
      });
      return needsMe(
        "chat",
        drafts.every(({ command }) =>
          isStaffDraft(command)
            ? roleMayOperate(member.role)
            : roleMayConfigure(member.role),
        ),
        drafts.map(({ draftId, command, createdAt }) => ({
          id: draftId,
          what: `Confirm the card in your chat: ${command.family.replaceAll("_", " ")}`,
          since: createdAt,
        })),
        drafts.length === CARDS,
      );
    },
  },
];
