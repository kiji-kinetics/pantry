import { resolveIntegrationAccount } from "@kiji-kinetics/connections/data/integration-account";
import { readFirstProviderResources } from "@kiji-kinetics/connections/data/provider-resource";
import { parseIntegrationAccountId } from "@kiji-kinetics/kernel/ids";
import {
  boundedList,
  CODE_WORD,
  defineRead,
  oneOf,
  orNull,
  RECORD_ID,
  writtenText,
} from "@kiji-kinetics/operations/read";
import { Type } from "typebox";

const RESOURCES = 50;

/** What Pantry found in one connected account. */
export const accountResourcesRead = defineRead({
  id: "account_resources.read",
  title: { en: "Contents of a connected account", ja: "接続先の内容" },
  description:
    "Read what Pantry found in one connected account: the channels of Slack, the locations and card readers of Square, the address of a mailbox or the number of WhatsApp. accountId comes from integration_list. search finds the resources whose name holds the text; null gives all, in the order of the name. access inaccessible means that Pantry sees the resource and cannot use it, for example a Slack channel that the app did not join. The list is as old as the last refresh of the account on the Integrations page.",
  words: {
    en: "Square locations, card readers of Square, which Slack channels can the app see, resources of the account, connected account contents, can the app use this channel",
    ja: "Squareの店舗、Squareの端末、カードリーダー、アプリが見えるSlackチャンネル、接続先の一覧、接続したアカウントの内容、このチャンネルは使えますか",
  },
  role: "viewer",
  readers: "page_roles",
  input: Type.Object(
    {
      accountId: RECORD_ID,
      search: orNull(Type.String({ pattern: "^[^\\n]{1,100}$" })),
    },
    { additionalProperties: false },
  ),
  subject: ({ accountId }) => ({ type: "integration_account", id: accountId }),
  view: Type.Object({
    account: Type.Object({
      provider: CODE_WORD,
      name: writtenText("member", 200),
      state: CODE_WORD,
    }),
    ...boundedList(
      "resources",
      Type.Object({
        resourceId: RECORD_ID,
        name: writtenText("member", 200),
        kind: CODE_WORD,
        access: oneOf(["accessible", "inaccessible"]),
      }),
      RESOURCES,
    ),
  }),
  run: async ({ scope }, input) => {
    const accountId = parseIntegrationAccountId(input.accountId);
    if (!accountId.ok) return { kind: "missing" };
    const target = {
      db: scope.database,
      organisationId: scope.organisationId,
      integrationAccountId: accountId.value,
    };
    const [account, page] = await Promise.all([
      resolveIntegrationAccount(target),
      readFirstProviderResources({ ...target, query: input.search ?? "" }),
    ]);
    if (!account.ok) return { kind: "missing" };
    if (!page.ok)
      return page.error.code === "provider_resource_query_invalid"
        ? {
            kind: "invalid",
            detail: "search holds a character that no name has.",
          }
        : { kind: "missing" };
    return {
      kind: "found",
      view: {
        account: {
          provider: account.value.provider,
          name: account.value.displayName,
          state: account.value.lifecycle.kind,
        },
        resources: page.value.resources.map((resource) => ({
          resourceId: resource.canonicalResourceId,
          name: resource.displayLabel,
          kind: resource.resourceKind,
          access: resource.accessState,
        })),
        more: page.value.more,
      },
    };
  },
});
