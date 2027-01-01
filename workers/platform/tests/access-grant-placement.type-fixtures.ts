import { settleAccessChanges } from "@kiji-kinetics/authority/access-control/access-changes";

declare const change: Parameters<typeof settleAccessChanges>[0];

const { scope, ...withoutScope } = change;
// @ts-expect-error Operator mutations require a resolved placement scope.
settleAccessChanges(withoutScope);
// @ts-expect-error A spread cannot reproduce the private scope identity.
settleAccessChanges({ ...change, scope: { ...scope } });
const { mutation, ...withoutMutation } = change;
// @ts-expect-error An access change includes receipt settlement in its transaction.
settleAccessChanges(withoutMutation);
