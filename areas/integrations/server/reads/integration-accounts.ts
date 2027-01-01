import { listIntegrationAccounts } from "@kiji-kinetics/connections/data/integration-account";
import {
  boundedList,
  CODE_WORD,
  defineRead,
  RECORD_ID,
  writtenText,
} from "@kiji-kinetics/operations/read";
import { Type } from "typebox";

const ACCOUNTS = 50;

export const integrationAccountsRead = defineRead({
  id: "integration_accounts.read",
  title: { en: "Connected accounts", ja: "接続したアカウント" },
  description:
    "Read the accounts of other services that are connected to the shop, as the Integrations page lists them: Slack, Square, Gmail, Google Drive, WhatsApp, the bank. It gives the name, the state and the accountId that the steps on an account need. state active means that it works, disabled means that a person turned it off, reauth_required means that a person must sign in again. main is the account that Pantry uses when a service has more than one. A removed account is not in the list. It gives no key and no content. For the AI accounts, use ai_models_read.",
  words: {
    en: "which integrations are connected, is Square connected, connected apps, is Gmail still on, list the integrations, which account needs a sign-in, connected services",
    ja: "どのサービスが接続されていますか、Squareは接続済みですか、連携の一覧、Gmailはまだ有効ですか、接続したアプリ、サインインが必要なアカウント",
  },
  role: "viewer",
  readers: "page_roles",
  input: Type.Object({}, { additionalProperties: false }),
  subject: () => ({ type: "integration_accounts", id: null }),
  view: Type.Object(
    boundedList(
      "accounts",
      Type.Object({
        accountId: RECORD_ID,
        provider: CODE_WORD,
        name: writtenText("member", 200),
        state: CODE_WORD,
        main: Type.Boolean(),
      }),
      ACCOUNTS,
    ),
  ),
  run: async ({ scope }) => {
    const accounts = (
      await listIntegrationAccounts({
        db: scope.database,
        organisationId: scope.organisationId,
      })
    ).filter(({ lifecycle }) => lifecycle.kind !== "revoked");
    return {
      kind: "found",
      view: {
        accounts: accounts.slice(0, ACCOUNTS).map((account) => ({
          accountId: account.integrationAccountId,
          provider: account.provider,
          name: account.displayName,
          state: account.lifecycle.kind,
          main: account.isDefaultForProvider,
        })),
        more: accounts.length > ACCOUNTS,
      },
    };
  },
});
