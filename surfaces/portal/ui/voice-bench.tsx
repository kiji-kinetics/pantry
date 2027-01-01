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
import type { VoiceHeard } from "@kiji-kinetics/control-api";
import { assertNever } from "@kiji-kinetics/std";
import type { Variant } from "@kiji-kinetics/type-utils";
import {
  entriesWithCode,
  plainCode,
  recordsNamed,
  spokenName,
} from "@kiji-kinetics/control-api/speech/names";
import {
  OPERATION_CARD,
  type VoiceWait,
} from "@kiji-kinetics/control-api/speech/voice-turn";
import {
  readBenchCommand,
  type BenchCommand,
  type BenchCommandRunner,
  type SpokenAnswer,
} from "@kiji-kinetics/surface-voice/ui/features/voice/bench-command";
import {
  attachVoiceBench,
  voiceCardsOnScreen,
  voiceSessionFor,
} from "@kiji-kinetics/surface-voice/ui/features/voice/host";
import { sendVoiceTurn } from "@kiji-kinetics/surface-voice/ui/features/voice/turn-request";
import {
  spokenSentences,
  type SpokenSentences,
} from "@kiji-kinetics/surface-voice/ui/features/voice/spoken-sentences";

const UNDO_MS = 120_000;
const READ_LIMIT_MS = 10_000;

type OwnBake = Readonly<{
  at: number;
  recordId: string;
  revision: number;
  pieces: number;
  name: string;
}>;

function writeKey(): string {
  return `portal-${crypto.randomUUID()}`;
}

function namesToAsk(names: readonly string[]): readonly string[] {
  return names.slice(0, 3);
}

const CANCEL = { en: "Cancel", ja: "キャンセル" } as const;

function voiceBenchRunner(organisationId: string): BenchCommandRunner {
  let bake: OwnBake | null = null;
  let card: VoiceWait | null = null;
  let asked: VoiceWait | null = null;

  async function sentence(
    text: string,
    heard: VoiceHeard,
  ): Promise<SpokenAnswer | null> {
    const session = voiceSessionFor(organisationId);
    const question = asked;
    asked = null;
    const answer = await sendVoiceTurn(organisationId, {
      text,
      language: session.voiceLanguage(),
      hearers: session.hearers(),
      conversationId: session.cardConversation,
      transcriptionPath: heard.path,
      transcriptionEngine: heard.engine,
      cards: voiceCardsOnScreen(organisationId) ? "here" : "today_page",
      waiting: question ?? card,
      askedLast: question !== null,
    });
    if (!answer.heard) return null;
    if (answer.changed) bake = null;
    asked = answer.waiting;
    if (asked?.kind === "card") {
      card = asked;
      if (asked.source === OPERATION_CARD && asked.phrase !== null)
        session.noteAnnounced(
          { kind: "operation", id: `${asked.id}.${asked.digest}` },
          asked.phrase,
        );
    }
    return { say: answer.say, speech: answer.speech };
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
      bake = null;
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
    bake = null;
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
    bake = {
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
    bake = null;
    return say.soldOut(item.title);
  }

  async function undoBake(
    { recordId, revision, pieces, name }: OwnBake,
    say: SpokenSentences,
  ): Promise<string> {
    await saveHandBake(
      organisationId,
      recordId,
      { action: "undo", revision },
      writeKey(),
    );
    bake = null;
    return say.bakeUndone(pieces, name);
  }

  function short(
    command: BenchCommand,
    say: SpokenSentences,
  ): Promise<SpokenAnswer> | null {
    switch (command.kind) {
      case "order":
        return order(command, say);
      case "baked":
        return baked(command, say);
      case "sold_out":
        return soldOut(command, say);
      case "undo":
        return bake === null || Date.now() - bake.at > UNDO_MS
          ? null
          : undoBake(bake, say);
      default:
        return assertNever(command);
    }
  }

  return (command, heard) => {
    if (command.kind === "stop")
      return asked === null
        ? Promise.resolve(null)
        : sentence(
            CANCEL[voiceSessionFor(organisationId).voiceLanguage()],
            heard,
          );
    const { text } = command;
    const known = command.kind === "send" ? readBenchCommand(text) : null;
    const answer =
      known === null ? null : short(known, spokenSentences(organisationId));
    return answer ?? sentence(text, heard);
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
