import { operationMerchant } from "@kiji-kinetics/area-commerce-contract/server/operation-merchant";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import type { TerminalAssignment } from "@kiji-kinetics/commerce-contracts";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { Result } from "@kiji-kinetics/kernel/result";
import {
  defineOperation,
  refused,
  type OperationCard,
  type OperationCardContext,
  type OperationContext,
  type OperationFact,
  type OperationRefusal,
  type OperationRun,
  type Words,
} from "@kiji-kinetics/operations/operation";
import { oneOf, RECORD_ID } from "@kiji-kinetics/operations/read";
import { exhaustiveList } from "@kiji-kinetics/std";
import { Type } from "typebox";
import {
  activateCounterPairing,
  assignSquarePosAppCounter,
  configureSandboxCounter,
  type CounterTerminalAssigned,
  type CounterTerminalRefusal,
} from "../counter-terminal-changes";
import {
  readTerminalConfiguration,
  SQUARE_SANDBOX_TEST_DEVICES,
} from "../counter-terminals";
import { readActiveTerminalAssignment } from "../data/terminal-assignment-store";
import { retireCounterTerminal } from "../terminal-retirement";

/**
 * What takes the cards of a counter (Plan 90), as operations (FND-12). The
 * Counters & payments page and the agent run the same steps of the shop. The
 * start of a pairing stays a route: its answer holds a code.
 */

type TargetKind = TerminalAssignment["target"]["kind"];

const TARGET_KINDS = exhaustiveList<TargetKind>()([
  "sandbox_simulated",
  "paired_physical",
  "lan_gateway_device",
  "square_pos_app",
]);

const PROVIDER_ID = Type.String({ pattern: "^[A-Za-z0-9_:.-]{1,128}$" });
const TEST_DEVICE_ID = Type.String({ pattern: "^[a-f0-9-]{36}$" });

const LABELS = {
  counter: { en: "Counter", ja: "カウンター" },
  cards: { en: "Card payments", ja: "カード決済" },
  squareLocation: { en: "Square location", ja: "Squareの店舗" },
  testDevice: { en: "Test device", ja: "テスト端末" },
} as const satisfies Readonly<Record<string, Words>>;

const NONE: Words = { en: "none", ja: "なし" };

const KIND_WORDS: Readonly<Record<TargetKind, Words>> = {
  sandbox_simulated: {
    en: "test device of the Square sandbox",
    ja: "Squareサンドボックスのテスト端末",
  },
  paired_physical: { en: "Square Terminal", ja: "Square Terminal" },
  lan_gateway_device: {
    en: "terminal on the shop gateway",
    ja: "店舗ゲートウェイの決済端末",
  },
  square_pos_app: {
    en: "Square app on a tablet",
    ja: "タブレットのSquareアプリ",
  },
};

const TEST_OUTCOMES: Readonly<
  Record<(typeof SQUARE_SANDBOX_TEST_DEVICES)[number]["expectedOutcome"], Words>
> = {
  success: { en: "the payment passes", ja: "決済が成功する" },
  buyer_cancel: { en: "the buyer cancels", ja: "お客様がキャンセルする" },
  timeout: { en: "the payment times out", ja: "決済がタイムアウトする" },
};

/** What a step of a counter terminal answers when it changes nothing. */
type StepRefusal = Exclude<
  CounterTerminalRefusal,
  | "commerce_unavailable"
  | "square_unavailable"
  | "terminal_collection_unverifiable"
>;

const READ_AGAIN =
  "Call terminals_read for the counters, the Square accounts and their locations. Do not guess an id.";

const REFUSALS = {
  commerce_system_missing: {
    status: 409,
    words: {
      en: "The shop has no Kiji Checkout yet. Set it up first. Nothing changed.",
      ja: "Kiji Checkoutがまだ設定されていません。先に設定してください。変更していません。",
    },
    agent: "Tell the person. Do not call the tool again in this turn.",
  },
  development_organisation_required: {
    status: 409,
    words: {
      en: "A test device is only for a development Organisation. Nothing changed.",
      ja: "テスト端末は開発用の組織でのみ使えます。変更していません。",
    },
    agent: "Tell the person. Do not call the tool again in this turn.",
  },
  production_organisation_required: {
    status: 409,
    words: {
      en: "This step is only for a production Organisation. A development Organisation uses a test device. Nothing changed.",
      ja: "この操作は本番用の組織でのみ使えます。開発用の組織ではテスト端末を使います。変更していません。",
    },
    agent: "Tell the person. Do not call the tool again in this turn.",
  },
  terminal_configuration_invalid: {
    status: 422,
    words: {
      en: "That counter, Square location and device do not fit together. Nothing changed.",
      ja: "カウンター、Squareの店舗、端末の組み合わせが正しくありません。変更していません。",
    },
    agent: READ_AGAIN,
  },
  terminal_pairing_invalid: {
    status: 422,
    words: {
      en: "That pairing does not fit this counter. Nothing changed.",
      ja: "このペアリングはこのカウンターに使えません。変更していません。",
    },
  },
  terminal_pairing_open: {
    status: 409,
    words: {
      en: "The Square Terminal is not paired yet. Type the code on the Terminal first.",
      ja: "Square Terminalのペアリングがまだ完了していません。先に端末でコードを入力してください。",
    },
  },
  terminal_pairing_expired: {
    status: 409,
    words: {
      en: "That pairing code is no longer good. Start the pairing again.",
      ja: "このペアリングコードは期限切れです。もう一度ペアリングを開始してください。",
    },
  },
  integration_account_not_found: {
    status: 404,
    words: {
      en: "That Square account is not connected to the shop. Nothing changed.",
      ja: "そのSquareアカウントは接続されていません。変更していません。",
    },
    agent: READ_AGAIN,
  },
  square_request_refused: {
    status: 409,
    words: {
      en: "Square refused the request. Nothing changed.",
      ja: "Squareがリクエストを受け付けませんでした。変更していません。",
    },
  },
  terminal_assignment_corrupt: {
    status: 409,
    words: {
      en: "Pantry cannot read the terminal of this counter. Nothing changed.",
      ja: "このカウンターの決済端末の記録を読み取れません。変更していません。",
    },
    agent: "Tell the person. Do not call the tool again in this turn.",
  },
  terminal_assignment_conflict: {
    status: 409,
    words: {
      en: "The terminal of this counter changed at the same time. Look at the counter again.",
      ja: "同時にこのカウンターの決済端末が変更されました。もう一度確認してください。",
    },
    agent: "Call terminals_read, then ask the person again.",
  },
  terminal_collection_unresolved: {
    status: 409,
    words: {
      en: "The terminal of this counter still takes a payment, or the result of a payment is not known. Finish that payment on the Register first. Nothing changed.",
      ja: "このカウンターの決済端末は決済の処理中か、結果が確定していません。先にレジでその決済を完了してください。変更していません。",
    },
    agent: "Tell the person. Do not call the tool again in this turn.",
  },
} as const satisfies Readonly<Record<StepRefusal, OperationRefusal>>;

const COUNTER_MISSING = {
  status: 404,
  words: {
    en: "This counter has no terminal now. Nothing changed.",
    ja: "このカウンターには決済端末がありません。変更していません。",
  },
  agent: READ_AGAIN,
} as const;

type StepContext = OperationCardContext<Env>;

const TERMINAL_STEP = {
  subject: ({ pantryLocationId }: Readonly<{ pantryLocationId: string }>) => ({
    type: "counter_terminal",
    id: pantryLocationId,
  }),
  // The card names the counter and the Square location of the shop.
  content: {
    scope: "cafe:counter-terminals",
    reaches: "organisation",
    readers: "asker",
  },
  // A counter keeps its new terminal: the terminal of before does not come
  // back, and a person at the counter sees the change at the next sale.
  level: 2,
  undo: { kind: "final" },
  readBack: "terminals_read",
} as const;

/** An admin sets what takes the cards of a counter, as on the page. */
const ASSIGN_STEP = {
  ...TERMINAL_STEP,
  authority: {
    capability: CAPABILITY_KEYS.commerceCounterTerminalChange,
    role: "admin",
    readRole: "viewer",
  },
  repeat: "value",
} as const;

const assignedOutcome = Type.Object(
  {
    pantryLocationId: RECORD_ID,
    targetKind: oneOf(TARGET_KINDS),
    revision: Type.Integer({ minimum: 1 }),
    /** False: the counter had this terminal already. */
    changed: Type.Boolean(),
  },
  { additionalProperties: false },
);

const assignedSay = {
  en: ({ changed, targetKind }: CounterTerminalAssigned) =>
    changed
      ? `The counter takes cards through the ${KIND_WORDS[targetKind].en} now.`
      : `The counter used the ${KIND_WORDS[targetKind].en} already.`,
  ja: ({ changed, targetKind }: CounterTerminalAssigned) =>
    changed
      ? `このカウンターは${KIND_WORDS[targetKind].ja}でカード決済を受け付けます。`
      : `このカウンターはすでに${KIND_WORDS[targetKind].ja}を使っています。`,
};

const squareSelection = {
  pantryLocationId: RECORD_ID,
  integrationAccountId: PROVIDER_ID,
  providerLocationId: PROVIDER_ID,
};

export const counterTerminalSandboxSet = defineOperation({
  id: "counter_terminal.sandbox_set",
  title: {
    en: "Give a counter a test device",
    ja: "カウンターにテスト端末を設定",
  },
  description:
    "In a development Organisation, let a test device of the Square sandbox take the cards of one counter, as an admin does on Counters & payments. " +
    "Give pantryLocationId (a place of terminals_read), integrationAccountId and providerLocationId (a Square account and one of its locations, from terminals_read) and testDeviceId (a test device of terminals_read: each one always ends a payment the same way). " +
    "It replaces the terminal that the counter has. A counter whose terminal still takes a payment keeps it.",
  input: Type.Object(
    { ...squareSelection, testDeviceId: TEST_DEVICE_ID },
    { additionalProperties: false },
  ),
  outcome: assignedOutcome,
  refusals: REFUSALS,
  ...ASSIGN_STEP,
  card: async (
    context: StepContext,
    input,
  ): Promise<OperationCard<StepRefusal>> => {
    const device = SQUARE_SANDBOX_TEST_DEVICES.find(
      ({ testDeviceId }) => testDeviceId === input.testDeviceId,
    );
    if (device === undefined) return refused("terminal_configuration_invalid");
    const facts = await assignFacts(context, input, "sandbox_simulated");
    return facts.kind === "card"
      ? {
          kind: "card",
          facts: [
            ...facts.facts,
            {
              label: LABELS.testDevice,
              before: null,
              after: TEST_OUTCOMES[device.expectedOutcome],
            },
          ],
        }
      : facts;
  },
  say: assignedSay,
  run: async (context: OperationContext<Env>, input) =>
    assignedRun(await configureSandboxCounter(depsOf(context), input)),
});

export const counterTerminalSquareAppAssign = defineOperation({
  id: "counter_terminal.square_app_assign",
  title: {
    en: "Let the Square app take the cards of a counter",
    ja: "カウンターのカード決済をSquareアプリにする",
  },
  description:
    "Let the Square Point of Sale app on a tablet take the cards of one counter, as an admin does on Counters & payments (production only). " +
    "Give pantryLocationId (a place of terminals_read), and integrationAccountId and providerLocationId (a Square account and one of its locations, from terminals_read). " +
    "It replaces the terminal that the counter has: the Register then hands each card payment to the Square app on that tablet. A counter whose terminal still takes a payment keeps it. " +
    "A Square Terminal is paired by a person on the page, who types its code on the Terminal: no tool does that.",
  input: Type.Object(squareSelection, { additionalProperties: false }),
  outcome: assignedOutcome,
  refusals: REFUSALS,
  ...ASSIGN_STEP,
  card: (context: StepContext, input) =>
    assignFacts(context, input, "square_pos_app"),
  say: assignedSay,
  run: async (context: OperationContext<Env>, input) =>
    assignedRun(await assignSquarePosAppCounter(depsOf(context), input)),
});

export const counterTerminalPair = defineOperation({
  id: "counter_terminal.pair",
  title: {
    en: "Use a paired Square Terminal at a counter",
    ja: "ペアリングしたSquare Terminalをカウンターで使う",
  },
  description:
    "Let the Square Terminal that a person just paired take the cards of one counter. A person starts the pairing on Counters & payments and types its code on the Terminal.",
  input: Type.Object(
    {
      pantryLocationId: RECORD_ID,
      integrationAccountId: PROVIDER_ID,
      deviceCodeId: PROVIDER_ID,
    },
    { additionalProperties: false },
  ),
  outcome: assignedOutcome,
  refusals: REFUSALS,
  ...TERMINAL_STEP,
  // The pairing is made with a code that only the person at the Terminal has.
  authority: { capability: null, role: "admin", readRole: "viewer" },
  humanOnly: "secret",
  repeat: "value",
  card: async (
    context: StepContext,
    { pantryLocationId },
  ): Promise<OperationCard<StepRefusal>> => {
    const counter = await readCounter(context, pantryLocationId);
    return counter.kind === "refused"
      ? counter
      : {
          kind: "card",
          facts: [
            counter.fact,
            {
              label: LABELS.cards,
              before: counter.before,
              after: KIND_WORDS.paired_physical,
            },
          ],
        };
  },
  say: assignedSay,
  run: async (context: OperationContext<Env>, input) =>
    assignedRun(await activateCounterPairing(depsOf(context), input)),
});

type RetireRefusal =
  | "counter_terminal_missing"
  | "terminal_assignment_corrupt"
  | "terminal_assignment_conflict"
  | "terminal_collection_unresolved";

export const counterTerminalRetire = defineOperation({
  id: "counter_terminal.retire",
  title: {
    en: "Stop the card terminal of a counter",
    ja: "カウンターの決済端末を停止",
  },
  description:
    "Stop what takes the cards of one counter, as Stop does on Counters & payments. Give pantryLocationId of a counter of terminals_read. " +
    "The counter then takes no card until an admin gives it a terminal again; cash still works. A counter whose terminal still takes a payment keeps it. Only when the person asks to stop the cards of this counter.",
  input: Type.Object(
    { pantryLocationId: RECORD_ID },
    { additionalProperties: false },
  ),
  outcome: Type.Object(
    { pantryLocationId: RECORD_ID, retired: Type.Literal(true) },
    { additionalProperties: false },
  ),
  refusals: {
    counter_terminal_missing: COUNTER_MISSING,
    terminal_assignment_corrupt: REFUSALS.terminal_assignment_corrupt,
    terminal_assignment_conflict: REFUSALS.terminal_assignment_conflict,
    terminal_collection_unresolved: REFUSALS.terminal_collection_unresolved,
  },
  ...TERMINAL_STEP,
  // Staff stop a terminal at the counter, as on the page.
  authority: {
    capability: CAPABILITY_KEYS.commerceCounterTerminalChange,
    role: "operator",
    readRole: "viewer",
  },
  repeat: "value",
  card: async (
    context: StepContext,
    { pantryLocationId },
  ): Promise<OperationCard<RetireRefusal>> => {
    const counter = await readCounter(context, pantryLocationId);
    if (counter.kind === "refused") return counter;
    if (counter.before === NONE) return refused("counter_terminal_missing");
    return {
      kind: "card",
      facts: [
        counter.fact,
        { label: LABELS.cards, before: counter.before, after: NONE },
      ],
    };
  },
  say: {
    en: () => "The counter takes no card now.",
    ja: () => "このカウンターのカード決済を停止しました。",
  },
  run: async (
    context: OperationContext<Env>,
    { pantryLocationId },
  ): Promise<
    OperationRun<
      Readonly<{ pantryLocationId: string; retired: true }>,
      RetireRefusal
    >
  > => {
    const { env, scope, now } = context;
    const retired = await retireCounterTerminal({
      env,
      scope,
      organisationId: scope.organisationId,
      pantryLocationId,
      now,
    });
    if (retired.ok)
      return { kind: "done", outcome: { pantryLocationId, retired: true } };
    switch (retired.error.code) {
      case "terminal_assignment_not_found":
        return refused("counter_terminal_missing");
      case "terminal_collection_unverifiable":
        return { kind: "unavailable" };
      default:
        return refused(retired.error.code);
    }
  },
});

function depsOf({ env, scope, now }: OperationContext<Env>) {
  return { env, scope, now };
}

function assignedRun(
  assigned: Result<
    CounterTerminalAssigned,
    Readonly<{ code: CounterTerminalRefusal }>
  >,
): OperationRun<CounterTerminalAssigned, StepRefusal> {
  if (assigned.ok) return { kind: "done", outcome: assigned.value };
  switch (assigned.error.code) {
    // Nothing changed: Commerce, Square or the gateway did not answer.
    case "commerce_unavailable":
    case "square_unavailable":
    case "terminal_collection_unverifiable":
      return { kind: "unavailable" };
    default:
      return refused(assigned.error.code);
  }
}

type CounterNow =
  | Readonly<{ kind: "found"; fact: OperationFact; before: Words }>
  | Readonly<{ kind: "refused"; code: "terminal_assignment_corrupt" }>;

/** The counter and what takes its cards today, for a card. */
async function readCounter(
  context: StepContext,
  pantryLocationId: string,
): Promise<CounterNow> {
  const { scope } = context;
  const [current, place] = await Promise.all([
    readActiveTerminalAssignment(
      scope.database,
      scope.organisationId,
      pantryLocationId,
    ),
    placeName(context, pantryLocationId),
  ]);
  if (!current.ok && current.error.code === "terminal_assignment_corrupt")
    return refused("terminal_assignment_corrupt");
  return {
    kind: "found",
    // The name of a place is text of a person, so it is the value of the line.
    fact: { label: LABELS.counter, before: null, after: place, written: true },
    before: current.ok ? KIND_WORDS[current.value.target.kind] : NONE,
  };
}

/** The name of the place of a counter. An unknown place keeps its id. */
async function placeName(
  context: StepContext,
  pantryLocationId: string,
): Promise<string> {
  const merchant = await operationMerchant(context);
  const catalog =
    merchant === null
      ? null
      : await merchant.client.readMerchantCatalog(merchant.merchantId);
  if (catalog === null || !catalog.ok)
    throw new Error("Commerce gave no places of the shop");
  return (
    catalog.value.resources.locations.find(
      ({ id }) => String(id) === pantryLocationId,
    )?.name ?? pantryLocationId
  );
}

/** The lines of a card that gives a counter another terminal. */
async function assignFacts(
  context: StepContext,
  selection: Readonly<{
    pantryLocationId: string;
    integrationAccountId: string;
    providerLocationId: string;
  }>,
  next: TargetKind,
): Promise<OperationCard<StepRefusal>> {
  const [counter, configuration] = await Promise.all([
    readCounter(context, selection.pantryLocationId),
    readTerminalConfiguration(context.env, context.scope),
  ]);
  if (counter.kind === "refused") return counter;
  if (configuration.kind === "unavailable")
    throw new Error("Commerce gave no counters of the shop");
  if (configuration.kind === "blocked") return refused(configuration.reason);
  const account = configuration.squareAccounts.find(
    (choice) => choice.integrationAccountId === selection.integrationAccountId,
  );
  if (account === undefined)
    return refused(
      next === "sandbox_simulated"
        ? "terminal_configuration_invalid"
        : "integration_account_not_found",
    );
  const location = account.locations.find(
    (choice) => choice.providerLocationId === selection.providerLocationId,
  );
  if (
    location === undefined ||
    !configuration.pantryLocations.some(
      (place) =>
        place.pantryLocationId === selection.pantryLocationId &&
        place.currency === location.currency,
    )
  )
    return refused("terminal_configuration_invalid");
  return {
    kind: "card",
    facts: [
      counter.fact,
      { label: LABELS.cards, before: counter.before, after: KIND_WORDS[next] },
      {
        label: LABELS.squareLocation,
        before: null,
        after: location.displayName,
        written: true,
      },
    ],
  };
}
