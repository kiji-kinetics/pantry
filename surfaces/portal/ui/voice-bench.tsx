import * as React from "react";

import {
  advanceOrder,
  readOrderQueue,
  readSoldOutItems,
  writeSoldOut,
} from "@kiji-kinetics/area-cafe/ui/features/order-queue/requests";
import {
  newHandRecordId,
  readBakes,
  saveHandBake,
} from "@kiji-kinetics/area-kitchen/ui/features/bakes/requests";
import {
  HIGHEST_SPOKEN_LEVEL,
  type SoldOutItem,
} from "@kiji-kinetics/control-api";
import {
  answerOperationCard,
  sendSpokenOperation,
  type SpokenOperationAnswer,
} from "@kiji-kinetics/control/portal/operation-client";
import { assertNever } from "@kiji-kinetics/std";
import type { Variant } from "@kiji-kinetics/type-utils";
import {
  entriesWithCode,
  plainCode,
  recordsNamed,
  spokenName,
  type BenchCommand,
  type BenchCommandRunner,
} from "@kiji-kinetics/surface-voice/ui/features/voice/bench-command";
import { readPhrase } from "@kiji-kinetics/surface-voice/ui/features/voice/approvals";
import {
  attachVoiceBench,
  voiceCardsOnScreen,
  voiceSessionFor,
} from "@kiji-kinetics/surface-voice/ui/features/voice/host";
import { voiceLanguageChoice } from "@kiji-kinetics/surface-voice/ui/features/voice/setting";
import {
  spokenSentences,
  type SpokenSentences,
} from "@kiji-kinetics/surface-voice/ui/features/voice/spoken-sentences";
import { WAKE_PHRASE } from "@kiji-kinetics/surface-voice/ui/features/voice/wake-phrase";

const UNDO_MS = 120_000;
const READ_LIMIT_MS = 10_000;

type Undoable = Readonly<{ at: number }> &
  (
    | Readonly<{
        kind: "baked";
        recordId: string;
        revision: number;
        pieces: number;
        name: string;
      }>
    | Readonly<{ kind: "sold_out"; item: SoldOutItem }>
    | Readonly<{ kind: "order" }>
  );

function writeKey(): string {
  return `portal-${crypto.randomUUID()}`;
}

function namesToAsk(names: readonly string[]): readonly string[] {
  return names.slice(0, 3);
}

function voiceBenchRunner(organisationId: string): BenchCommandRunner {
  let last: Undoable | null = null;
  let forgetPhrase: () => void = () => undefined;
  const conversationId = `conv_${crypto.randomUUID()}`;

  async function sentence(
    { text }: Variant<BenchCommand, "sentence">,
    say: SpokenSentences,
  ): Promise<string | null> {
    const language = voiceLanguageChoice(organisationId);
    const answer = await sendSpokenOperation(organisationId, text);
    switch (answer.kind) {
      case "not_heard":
        return null;
      case "said":
        return answer.words[language];
      case "asks":
        if (
          answer.card.level <= HIGHEST_SPOKEN_LEVEL &&
          voiceCardsOnScreen(organisationId)
        )
          return answer.words[language];
        return `${answer.words[language]} ${await howToAnswer(answer.card, say)}`;
      default:
        return assertNever(answer);
    }
  }

  async function howToAnswer(
    card: Variant<SpokenOperationAnswer, "asks">["card"],
    say: SpokenSentences,
  ): Promise<string> {
    const session = voiceSessionFor(organisationId);
    const target = {
      kind: "operation",
      id: `${card.id}.${card.digest}`,
    } as const;
    const confirmation =
      session.takesSpokenApprovals() && card.level <= HIGHEST_SPOKEN_LEVEL
        ? await readPhrase({ session, conversationId }, target)
        : null;
    if (confirmation === null) return say.waitsOnToday;
    const { phrase } = confirmation;
    forgetPhrase();
    const forget = session.registerApproval({
      conversationId,
      target,
      phrase,
      approve: async () => {
        forget();
        const end = await answerOperationCard(
          organisationId,
          card,
          "allow",
          true,
        );
        const words = end.words?.en ?? null;
        if (!end.ok) return words ?? say.didNotWork;
        return words === null ? null : { said: words };
      },
    });
    forgetPhrase = forget;
    return say.sayToConfirm(WAKE_PHRASE, phrase);
  }

  async function order(
    command: Variant<BenchCommand, "order">,
    say: SpokenSentences,
  ): Promise<string> {
    const entries = await readOrderQueue(
      organisationId,
      AbortSignal.timeout(READ_LIMIT_MS),
    );
    const found = entriesWithCode(entries, command.code);
    const [entry] = found;
    if (entry === undefined) return say.noOrder(say.code(command.code));
    if (found.length > 1)
      return say.severalOrders(found.length, say.code(command.code));
    const code = say.code(plainCode(entry.code));
    if (command.action === "ready") {
      if (entry.stage === "ready") return say.readyAlready(code);
      await advanceOrder(
        organisationId,
        { fulfillmentId: entry.fulfillmentId, action: "ready" },
        writeKey(),
      );
      last = { kind: "order", at: Date.now() };
      const left =
        entries.filter((other) => other.stage === "preparing").length - 1;
      return say.ready(code, left);
    }
    if (entry.stage !== "ready") return say.notReadyYet(code);
    await advanceOrder(
      organisationId,
      { fulfillmentId: entry.fulfillmentId, action: "hand_over" },
      writeKey(),
    );
    last = { kind: "order", at: Date.now() };
    return say.handedOver(code);
  }

  async function baked(
    command: Variant<BenchCommand, "baked">,
    say: SpokenSentences,
  ): Promise<string> {
    const board = await readBakes(
      organisationId,
      AbortSignal.timeout(READ_LIMIT_MS),
    );
    const found = recordsNamed(
      board.products,
      (product) => product.name,
      command.product,
    );
    const [product] = found;
    if (product === undefined)
      return say.noProduct(spokenName(command.product));
    if (found.length > 1)
      return say.whichOne(namesToAsk(found.map((other) => other.name)));
    const record = await saveHandBake(
      organisationId,
      newHandRecordId(),
      {
        action: "record",
        inventoryItemId: product.inventoryItemId,
        plannedPieces: command.pieces,
        goodPieces: command.pieces,
      },
      writeKey(),
    );
    if (record.state === "refused") return say.bakeRefused(product.name);
    last = {
      kind: "baked",
      at: Date.now(),
      recordId: record.recordId,
      revision: record.revision,
      pieces: command.pieces,
      name: product.name,
    };
    return say.bakeRecorded(command.pieces, product.name);
  }

  async function soldOut(
    command: Variant<BenchCommand, "sold_out">,
    say: SpokenSentences,
  ): Promise<string> {
    const items = await readSoldOutItems(
      organisationId,
      AbortSignal.timeout(READ_LIMIT_MS),
    );
    const found = recordsNamed(items, (item) => item.title, command.product);
    const [item] = found;
    if (item === undefined) return say.noMenuItem(spokenName(command.product));
    if (found.length > 1)
      return say.whichOne(namesToAsk(found.map((other) => other.title)));
    if (item.soldOutUntil !== null) return say.soldOutAlready(item.title);
    await writeSoldOut(organisationId, item, writeKey());
    last = {
      kind: "sold_out",
      at: Date.now(),
      item: { ...item, soldOutUntil: new Date().toISOString() },
    };
    return say.soldOut(item.title);
  }

  async function undo(say: SpokenSentences): Promise<string> {
    const action = last;
    if (action === null || Date.now() - action.at > UNDO_MS)
      return say.nothingToUndo;
    switch (action.kind) {
      case "order":
        return say.orderNoUndo;
      case "baked":
        await saveHandBake(
          organisationId,
          action.recordId,
          { action: "undo", revision: action.revision },
          writeKey(),
        );
        last = null;
        return say.bakeUndone(action.pieces, action.name);
      case "sold_out":
        await writeSoldOut(organisationId, action.item, writeKey());
        last = null;
        return say.onSaleAgain(action.item.title);
      default:
        return assertNever(action);
    }
  }

  return (command) => {
    const say = spokenSentences(organisationId);
    switch (command.kind) {
      case "order":
        return order(command, say);
      case "baked":
        return baked(command, say);
      case "sold_out":
        return soldOut(command, say);
      case "undo":
        return undo(say);
      case "sentence":
        return sentence(command, say);
      default:
        return assertNever(command);
    }
  };
}

export default function VoiceBench(
  props: Readonly<{ organisationId: string }>,
): React.ReactNode {
  const { organisationId } = props;
  React.useEffect(
    () => attachVoiceBench(organisationId, voiceBenchRunner(organisationId)),
    [organisationId],
  );
  return null;
}
