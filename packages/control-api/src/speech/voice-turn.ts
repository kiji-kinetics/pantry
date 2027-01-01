import { Type, type Static } from "typebox";
import { Value } from "typebox/value";
import { literalUnion, textLimit } from "@kiji-kinetics/contract-schema";

import { VOICE_HEARERS } from "../pending-decisions.ts";
import { chatTranscriptionPathSchema, languageSchema } from "../voice.ts";
import { voiceEngineIdSchema } from "../voice-engines.ts";

const strict = { additionalProperties: false } as const;

export const SPOKEN_CHOICES = 5;

const CARD_PLACES = ["here", "today_page", "phone"] as const;
export type CardPlace = (typeof CARD_PLACES)[number];

const operationId = Type.String({ pattern: "^[a-z][a-z_.]{0,99}$" });

export const OPERATION_CARD = "operation";

const waitingCardFields = {
  source: Type.String({ pattern: "^[a-z][a-z_]{0,39}$" }),
  id: textLimit(Type.String({ minLength: 1, maxLength: 200 })),
};

const voiceWaitSchema = Type.Union([
  Type.Object(
    {
      kind: Type.Literal("card"),
      ...waitingCardFields,
      digest: Type.String({ pattern: "^[0-9a-f]{64}$" }),
      phrase: Type.Union([
        textLimit(Type.String({ minLength: 1, maxLength: 100 })),
        Type.Null(),
      ]),
    },
    strict,
  ),
  Type.Object(
    {
      kind: Type.Literal("cards"),
      cards: Type.Array(Type.Object(waitingCardFields, strict), {
        minItems: 2,
        maxItems: SPOKEN_CHOICES,
      }),
    },
    strict,
  ),
  Type.Object(
    {
      kind: Type.Literal("choice"),
      operation: operationId,
      options: Type.Array(
        Type.Object(
          {
            label: textLimit(Type.String({ maxLength: 400 })),
            input: Type.Unknown(),
          },
          strict,
        ),
        { minItems: 2, maxItems: SPOKEN_CHOICES },
      ),
    },
    strict,
  ),
]);
export type VoiceWait = Static<typeof voiceWaitSchema>;

const voiceTurnRequestSchema = Type.Object(
  {
    text: textLimit(Type.String({ minLength: 1, maxLength: 500 })),
    language: languageSchema,
    hearers: literalUnion(VOICE_HEARERS),
    conversationId: textLimit(Type.String({ minLength: 1, maxLength: 200 })),
    transcriptionPath: chatTranscriptionPathSchema,
    transcriptionEngine: Type.Optional(voiceEngineIdSchema),
    cards: literalUnion(CARD_PLACES),
    waiting: Type.Union([voiceWaitSchema, Type.Null()]),
    askedLast: Type.Boolean(),
  },
  strict,
);
export type VoiceTurnRequest = Static<typeof voiceTurnRequestSchema>;

const voiceTurnAnswerSchema = Type.Union([
  Type.Object({ ok: Type.Literal(true), heard: Type.Literal(false) }, strict),
  Type.Object(
    {
      ok: Type.Literal(true),
      heard: Type.Literal(true),
      say: textLimit(Type.String({ maxLength: 8000 })),
      speech: textLimit(Type.String({ maxLength: 8000 })),
      changed: Type.Boolean(),
      waiting: Type.Union([voiceWaitSchema, Type.Null()]),
    },
    strict,
  ),
]);
export type VoiceTurnAnswer = Static<typeof voiceTurnAnswerSchema>;

export const parseVoiceTurnRequest = (raw: unknown): VoiceTurnRequest | null =>
  Value.Check(voiceTurnRequestSchema, raw) ? raw : null;
export const parseVoiceTurnAnswer = (raw: unknown): VoiceTurnAnswer | null =>
  Value.Check(voiceTurnAnswerSchema, raw) ? raw : null;
