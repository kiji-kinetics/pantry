import { openMemberEntityPlane } from "@kiji-kinetics/area-commerce-contract/server/merchant-control";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { capabilityWords } from "@kiji-kinetics/authority/authorization/capability-words";
import { readCurrentOrganisationPolicySnapshot } from "@kiji-kinetics/authority/policy-snapshot";
import { publishOrganisationPolicy } from "@kiji-kinetics/authority/publish-policy";
import { versionedOperationMutation } from "@kiji-kinetics/control/worker/admission/operation-mutation";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  defineOperation,
  refused,
  type OperationCard,
  type OperationCardContext,
  type OperationContext,
  type OperationFact,
  type OperationRefusal,
  type OperationRun,
} from "@kiji-kinetics/operations/operation";
import { assertNever } from "@kiji-kinetics/std";
import { readOnboardingState } from "@kiji-kinetics/tenancy/data/organisation-onboarding-row";
import { Type } from "typebox";
import {
  EXPORT_TOOL_MODES,
  exportToolsAddedAt,
  publishCommerceExportPreset,
  type CommerceExportPresetError,
} from "../data/export-preset";

const REFUSALS = {
  commerce_not_set_up: {
    status: 409,
    words: {
      en: "The shop has no commerce system yet. Set it up first on the Integrations page. Nothing changed.",
      ja: "販売システムがまだありません。先に「連携」ページで設定してください。変更していません。",
    },
  },
  shop_state: {
    status: 409,
    words: {
      en: "The set-up of the shop changed at the same time, or the shop is archived. Try again. Nothing changed.",
      ja: "店舗の設定が同時に変更されたか、店舗がアーカイブ済みです。もう一度お試しください。変更していません。",
    },
  },
  export_tools_differ: {
    status: 409,
    words: {
      en: "The shop has an export area or export tools with other contents. Nothing changed.",
      ja: "内容の異なる輸出エリアまたは輸出ツールがすでにあります。変更していません。",
    },
  },
} as const satisfies Readonly<Record<string, OperationRefusal>>;

type Refusal = keyof typeof REFUSALS;
type Added = Readonly<{ changed: boolean }>;

const FACTS: readonly OperationFact[] = [
  {
    label: { en: "New agent", ja: "新しいエージェント" },
    before: null,
    after: { en: "Export coordinator", ja: "輸出の担当エージェント" },
  },
  {
    label: { en: "It works with", ja: "担当する内容" },
    before: null,
    after: {
      en: "Shipment lists, export documents and trade partners",
      ja: "出荷リスト、輸出書類、取引先",
    },
  },
  ...EXPORT_TOOL_MODES.map(({ capabilityId, mode }) => ({
    label: capabilityWords(capabilityId),
    before: null,
    after:
      mode === "enabled"
        ? { en: "Allowed", ja: "許可" }
        : { en: "Ask first", ja: "事前に確認" },
  })),
];

function notAdded({
  code,
}: CommerceExportPresetError): OperationRun<never, Refusal> {
  switch (code) {
    case "commerce_export_preset_owner_conflict":
    case "commerce_export_preset_drift":
      return refused("export_tools_differ");
    case "organisation_placement_conflict":
    case "commerce_export_preset_configuration_conflict":
      return refused("shop_state");
    case "commerce_export_preset_invalid":
    case "commerce_export_preset_organisation_not_found":
    case "commerce_export_preset_commerce_mismatch":
    case "commerce_export_preset_commerce_unavailable":
    case "commerce_export_preset_persistence_failed":
      return { kind: "unavailable" };
    default:
      return assertNever(code);
  }
}

async function inUse({
  scope: { database, organisationId },
}: Pick<OperationCardContext<Env>, "scope">): Promise<boolean> {
  const addedAt = await exportToolsAddedAt(database, organisationId);
  if (addedAt === null) return false;
  const policy = await readCurrentOrganisationPolicySnapshot(
    database,
    organisationId,
  );
  return policy.ok && addedAt <= policy.value.createdAt;
}

export const exportToolsAdd = defineOperation({
  id: "export_tools.add",
  title: { en: "Add the export tools", ja: "輸出ツールを追加" },
  description:
    "Give a shop that ships goods to other countries the export tools: an export coordinator agent, a shipment list, and views for export documents and trade partners. It turns on the permissions that this agent needs. Only when the person says that the shop ships abroad. The shop keeps the tools: no step takes them away.",
  words: {
    en: "we ship abroad, export documents, overseas orders, send goods to other countries, shipment list, trade partners",
    ja: "海外に発送する、輸出書類、海外からの注文、輸出、出荷リスト、取引先",
  },
  input: Type.Object({}, { additionalProperties: false }),
  outcome: Type.Object(
    { changed: Type.Boolean() },
    { additionalProperties: false },
  ),
  refusals: REFUSALS,
  subject: () => ({ type: "export_tools", id: null }),
  authority: {
    capability: CAPABILITY_KEYS.organisationAgentManage,
    role: "admin",
    readRole: "viewer",
  },
  content: {
    scope: "organisation:agents",
    reaches: "organisation",
    readers: "every_member",
  },
  level: 4,
  repeat: "value",
  undo: { kind: "final" },
  readBack: "agents_read",
  card: async (
    context: OperationCardContext<Env>,
  ): Promise<OperationCard<Refusal, Added>> =>
    (await inUse(context))
      ? { kind: "unchanged", facts: FACTS, outcome: { changed: false } }
      : { kind: "card", facts: FACTS },
  say: {
    en: ({ changed }) =>
      changed
        ? "The export tools are ready."
        : "The shop has the export tools already.",
    ja: ({ changed }) =>
      changed
        ? "輸出ツールの準備ができました。"
        : "輸出ツールはすでに追加済みです。",
  },
  run: async (
    context: OperationContext<Env>,
    input,
  ): Promise<OperationRun<Added, Refusal>> => {
    const { env, scope, actor, now } = context;
    const { database, organisationId } = scope;
    const [shop, commerce] = await Promise.all([
      readOnboardingState(database, organisationId),
      openMemberEntityPlane(env, {
        executionScope: scope,
        organisationId,
        membership: actor.member,
      }),
    ]);
    if (shop === null) return { kind: "unavailable" };
    if (!commerce.ok)
      return commerce.error === "commerce_binding_missing"
        ? refused("commerce_not_set_up")
        : { kind: "unavailable" };
    const added = await publishCommerceExportPreset({
      scope,
      environment: shop.environment,
      merchantId: commerce.value.merchantId,
      mutation: await versionedOperationMutation(
        context,
        "export_tools.add",
        input,
      ),
      client: commerce.value.plane,
    });
    if (!added.ok) return notAdded(added.error);
    return (await publishOrganisationPolicy(env, scope, now)) === null
      ? { kind: "unavailable" }
      : { kind: "done", outcome: { changed: true } };
  },
});
