import type { PendingDecisionSources } from "@kiji-kinetics/control/worker/pending-decisions";
import { roleMayConfigure } from "@kiji-kinetics/tenancy/data/control-plane";
import { needsMe, type NeedsMePart } from "./needs-me";
import { readerOf } from "./read-member";

/**
 * The decisions that wait (FND-06), as parts of "what needs me". Each store
 * is one part, so a store that does not answer hides no other store. A held
 * step and a permission request have their own readers, so only the person
 * who asked sees them.
 */
export function pendingDecisionParts<Bindings>(
  sourcesOf: (env: Bindings) => PendingDecisionSources,
): readonly NeedsMePart<Bindings>[] {
  return [
    {
      id: "action_approval",
      role: "viewer",
      readers: "page_roles",
      run: async (context) => {
        const actions = await sourcesOf(context.env).governedActions(
          readerOf(context),
        );
        return actions === null
          ? { kind: "unavailable" }
          : needsMe(
              "overview",
              roleMayConfigure(context.member.role),
              actions.map(({ id, verb, resourceKey, createdAt }) => ({
                id,
                what: `Approve ${verb} for ${resourceKey}`,
                since: createdAt,
              })),
            );
      },
    },
    {
      id: "held_step",
      role: "viewer",
      readers: "asker",
      run: async (context) =>
        needsMe(
          "overview",
          true,
          (await sourcesOf(context.env).heldOutputs(readerOf(context))).map(
            ({ id, summary }) => ({
              id,
              what: `Decide a held ${summary.effect === null ? "answer" : `step: ${summary.effect}`}`,
              since: summary.createdAt,
            }),
          ),
        ),
    },
    {
      id: "permission_request",
      role: "viewer",
      readers: "asker",
      run: async (context) =>
        needsMe(
          "overview",
          roleMayConfigure(context.member.role),
          (
            await sourcesOf(context.env).permissionRequests(readerOf(context))
          ).map(({ id, summary }) => ({
            id,
            what: `Permission for ${summary.itemLabels.join(", ")}, asked for ${summary.requesterName ?? "a member"}`,
            since: summary.createdAt,
          })),
        ),
    },
    {
      id: "operation",
      role: "viewer",
      readers: "asker",
      run: async (context) =>
        needsMe(
          "overview",
          // The store gives only what this person may decide.
          true,
          (await sourcesOf(context.env).operations(readerOf(context))).map(
            ({ id, title, createdAt }) => ({
              id,
              what: title.en,
              since: createdAt,
            }),
          ),
        ),
    },
    {
      id: "email_reply",
      role: "viewer",
      readers: "page_roles",
      run: async (context) =>
        needsMe(
          "inbox",
          true,
          (await sourcesOf(context.env).emailReviews(readerOf(context))).map(
            ({ id, message, createdAt }) => ({
              id,
              what:
                message === "gmail_reply"
                  ? "Review a reply before the mailbox sends it"
                  : "Review a new email before the mailbox sends it",
              since: createdAt,
            }),
          ),
        ),
    },
  ];
}
