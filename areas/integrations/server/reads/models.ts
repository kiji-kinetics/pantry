import { readOrganisationInferenceSelection } from "@kiji-kinetics/agent/data/organisation-inference-selection";
import { readClaudeConnection } from "@kiji-kinetics/agent/models/claude-connection";
import { readStoredCodexConnection } from "@kiji-kinetics/agent/models/codex-connection";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  defineRead,
  ISO_TIME,
  isoTime,
  isoTimeOrNull,
  oneOf,
  orNull,
  writtenText,
  type ReadContext,
} from "@kiji-kinetics/operations/read";
import { Type } from "typebox";

const NOT_CONNECTED = {
  signIn: null,
  plan: null,
  reason: null,
  connectedAt: null,
  checkedAt: null,
  use: null,
} as const;

/** The model that answers for the shop, and the accounts that it can use. */
export const aiModelsRead = defineRead({
  id: "ai_models.read",
  title: { en: "AI model accounts", ja: "AIモデルの接続" },
  description:
    "Read which AI model account answers for the shop (inUse) and the state of the ChatGPT and the Claude account. pantry_platform is the account of Pantry itself. The organisation_…_api_key kinds use a key of the shop. action_required means that an admin must sign in again on the Integrations page, and reason says why. chatGpt.use is what the last answer of the provider said about the plan: the percent that is used and when it starts again. It never gives a key, a sign-in address or a code.",
  words: {
    en: "which AI model do we use, is ChatGPT connected, is Claude connected, AI account, AI provider, AI sign in again, why does the AI not answer, ChatGPT plan used up, OpenAI key, Gemini",
    ja: "どのAIモデルを使っていますか、ChatGPTは接続されていますか、Claudeの接続、AIのアカウント、AIにもう一度サインイン、AIが答えない理由、ChatGPTのプランの残り、APIキー",
  },
  role: "viewer",
  readers: "page_roles",
  input: Type.Object({}, { additionalProperties: false }),
  subject: () => ({ type: "ai_models", id: null }),
  view: Type.Object({
    inUse: oneOf([
      "pantry_platform",
      "codex_subscription",
      "claude_oauth",
      "organisation_openai_api_key",
      "organisation_anthropic_api_key",
      "organisation_google_api_key",
    ]),
    chatGpt: Type.Object({
      state: oneOf(["disconnected", "connected", "action_required"]),
      /** A person started a sign-in and did not finish it. */
      signInOpen: Type.Boolean(),
      signIn: orNull(oneOf(["codex_device", "chatgpt_agent"])),
      plan: orNull(writtenText("pantry", 80)),
      reason: orNull(
        oneOf([
          "authorization_expired",
          "workspace_access_revoked",
          "device_authorization_unavailable",
          "account_unavailable",
        ]),
      ),
      connectedAt: orNull(ISO_TIME),
      checkedAt: orNull(ISO_TIME),
      use: orNull(
        Type.Object({
          usedPercent: Type.Number(),
          startsAgainAt: orNull(ISO_TIME),
          secondWindowUsedPercent: orNull(Type.Number()),
          secondWindowStartsAgainAt: orNull(ISO_TIME),
          credits: oneOf(["available", "exhausted"]),
        }),
      ),
    }),
    claude: Type.Object({
      state: oneOf(["disconnected", "connected", "action_required"]),
    }),
  }),
  run: async ({ env, scope, now }: ReadContext<Env>) => {
    const [selection, chatGpt, claude] = await Promise.all([
      readOrganisationInferenceSelection({
        db: scope.database,
        organisationId: scope.organisationId,
      }),
      readStoredCodexConnection({ scope, now }),
      readClaudeConnection({ scope, keys: env }),
    ]);
    if (selection === null) return { kind: "missing" };
    if (!chatGpt.ok) return { kind: "unavailable" };
    const { connection, signInOpen } = chatGpt.value;
    return {
      kind: "found",
      view: {
        inUse: selection.selection.kind,
        chatGpt: {
          state: connection.kind,
          signInOpen,
          ...(connection.kind === "disconnected"
            ? NOT_CONNECTED
            : {
                signIn: connection.signIn,
                plan: connection.planType,
                reason:
                  connection.kind === "action_required"
                    ? connection.reason
                    : null,
                connectedAt:
                  connection.kind === "connected"
                    ? isoTime(connection.connectedAt)
                    : null,
                checkedAt: isoTime(
                  connection.kind === "connected"
                    ? connection.verifiedAt
                    : connection.observedAt,
                ),
                use:
                  connection.allowance.kind === "available"
                    ? {
                        usedPercent: connection.allowance.usedPercent,
                        startsAgainAt: isoTimeOrNull(
                          connection.allowance.resetsAt,
                        ),
                        secondWindowUsedPercent:
                          connection.allowance.secondaryUsedPercent,
                        secondWindowStartsAgainAt: isoTimeOrNull(
                          connection.allowance.secondaryResetsAt,
                        ),
                        credits: connection.allowance.credits,
                      }
                    : null,
              }),
        },
        claude: { state: claude.kind },
      },
    };
  },
});
