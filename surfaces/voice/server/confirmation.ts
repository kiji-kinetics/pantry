import type { OrganisationDatabase } from "@kiji-kinetics/kernel/database-handles";
import {
  holdsJapaneseScript,
  isVoiceEngineId,
  type VoiceEngineId,
  type ChatTranscriptionPath,
  type VoiceConfirmation,
  type VoiceConfirmationCheck,
  type VoiceConfirmationReceipts,
  type VoiceConfirmationTarget,
} from "@kiji-kinetics/control-api";

import {
  heardPhrase,
  voicePhrase,
  type PhraseHead,
} from "@kiji-kinetics/control-api/speech/phrase";
import type { Language } from "@kiji-kinetics/std/language";

import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { UserId } from "@kiji-kinetics/control-api/ids";

const PHRASE_HEAD: Readonly<
  Record<VoiceConfirmationTarget["kind"], PhraseHead>
> = {
  configuration_draft: "change",
  slack_draft: "message",
  email_draft: "email",
  operation: "change",
};
const PHRASE_TTL_MS = 30 * 60_000;
const REFUSALS_BEFORE_NEW_PHRASE = 5;
const HEARD_FOR_MS = 60_000;

type Member = Readonly<{
  organisationId: OrganisationId;
  userId: UserId;
  conversationId: string;
}>;

export async function issueVoiceConfirmation(
  db: OrganisationDatabase,
  input: Member &
    Readonly<{
      target: VoiceConfirmationTarget;
      language: Language;
      now: number;
    }>,
): Promise<VoiceConfirmation> {
  const open = await db
    .prepare(
      `SELECT confirmation_id, phrase, expires_at FROM voice_confirmation
        WHERE organisation_id = ? AND user_id = ? AND conversation_id = ?
          AND target_kind = ? AND target_id = ? AND state = 'open' AND expires_at > ?`,
    )
    .bind(
      input.organisationId,
      input.userId,
      input.conversationId,
      input.target.kind,
      input.target.id,
      input.now,
    )
    .all<{ confirmation_id: string; phrase: string; expires_at: number }>();
  const existing = open.results.find(
    ({ phrase }) => holdsJapaneseScript(phrase) === (input.language === "ja"),
  );
  if (existing !== undefined)
    return {
      confirmationId: existing.confirmation_id,
      phrase: existing.phrase,
      expiresAt: existing.expires_at,
    };
  const confirmation = {
    confirmationId: crypto.randomUUID(),
    phrase: voicePhrase(
      input.language,
      PHRASE_HEAD[input.target.kind],
      crypto.getRandomValues(new Uint8Array(3)),
    ),
    expiresAt: input.now + PHRASE_TTL_MS,
  };
  await db
    .prepare(
      `INSERT INTO voice_confirmation
         (confirmation_id, organisation_id, user_id, conversation_id, target_kind,
          target_id, phrase, state, created_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'open', ?, ?)`,
    )
    .bind(
      confirmation.confirmationId,
      input.organisationId,
      input.userId,
      input.conversationId,
      input.target.kind,
      input.target.id,
      confirmation.phrase,
      input.now,
      confirmation.expiresAt,
    )
    .run();
  return confirmation;
}

export async function checkVoiceConfirmation(
  db: OrganisationDatabase,
  input: Member &
    Readonly<{
      transcript: string;
      transcriptionPath: ChatTranscriptionPath;
      transcriptionEngine: VoiceEngineId | null;
      now: number;
    }>,
): Promise<VoiceConfirmationCheck> {
  const known = await db
    .prepare(
      `SELECT confirmation_id, target_kind, target_id, phrase, state
         FROM voice_confirmation
        WHERE organisation_id = ?1 AND user_id = ?2 AND conversation_id = ?3
          AND ((state = 'open' AND expires_at > ?4)
            OR (state = 'matched' AND target_kind = 'operation'
              AND matched_at > ?5))
        ORDER BY state = 'matched'`,
    )
    .bind(
      input.organisationId,
      input.userId,
      input.conversationId,
      input.now,
      input.now - HEARD_FOR_MS,
    )
    .all<{
      confirmation_id: string;
      target_kind: VoiceConfirmationTarget["kind"];
      target_id: string;
      phrase: string;
      state: "open" | "matched";
    }>();
  const spoken = heardPhrase(input.transcript);
  const match = known.results.find((row) => heardPhrase(row.phrase) === spoken);
  if (match?.state === "matched")
    return {
      outcome: "matched",
      target: { kind: match.target_kind, id: match.target_id },
    };
  if (match !== undefined) {
    const spent = await db
      .prepare(
        `UPDATE voice_confirmation
            SET state = 'matched', matched_at = ?, transcription_path = ?,
                transcription_engine = ?
          WHERE confirmation_id = ? AND state = 'open'
          RETURNING confirmation_id`,
      )
      .bind(
        input.now,
        input.transcriptionPath,
        input.transcriptionEngine,
        match.confirmation_id,
      )
      .first();
    if (spent !== null)
      return {
        outcome: "matched",
        target: { kind: match.target_kind, id: match.target_id },
      };
    return { outcome: "refused" };
  }
  await db
    .prepare(
      `UPDATE voice_confirmation
          SET refused_attempts = refused_attempts + 1,
              state = CASE WHEN refused_attempts + 1 >= ? THEN 'spent' ELSE state END
        WHERE organisation_id = ? AND user_id = ? AND conversation_id = ?
          AND state = 'open'`,
    )
    .bind(
      REFUSALS_BEFORE_NEW_PHRASE,
      input.organisationId,
      input.userId,
      input.conversationId,
    )
    .run();
  return { outcome: "refused" };
}

export async function operationPhraseHeard(
  db: OrganisationDatabase,
  heard: Readonly<{
    organisationId: OrganisationId;
    userId: string;
    card: Readonly<{ decisionId: string; digest: string }>;
    now: number;
  }>,
): Promise<boolean> {
  const row = await db
    .prepare(
      `SELECT 1 AS heard FROM voice_confirmation
        WHERE organisation_id = ? AND user_id = ? AND target_kind = 'operation'
          AND target_id = ? AND state = 'matched' AND matched_at > ? LIMIT 1`,
    )
    .bind(
      heard.organisationId,
      heard.userId,
      `${heard.card.decisionId}.${heard.card.digest}`,
      heard.now - HEARD_FOR_MS,
    )
    .first();
  return row !== null;
}

export async function readVoiceConfirmationReceipts(
  db: OrganisationDatabase,
  input: Member,
): Promise<VoiceConfirmationReceipts["receipts"]> {
  const rows = await db
    .prepare(
      `SELECT target_kind, target_id, phrase, transcription_path,
              transcription_engine, matched_at
         FROM voice_confirmation
        WHERE organisation_id = ? AND user_id = ? AND conversation_id = ?
          AND state = 'matched'
        ORDER BY matched_at`,
    )
    .bind(input.organisationId, input.userId, input.conversationId)
    .all<{
      target_kind: VoiceConfirmationTarget["kind"];
      target_id: string;
      phrase: string;
      transcription_path: ChatTranscriptionPath;
      transcription_engine: string | null;
      matched_at: number;
    }>();
  return rows.results.map((row) => ({
    target: { kind: row.target_kind, id: row.target_id },
    phrase: row.phrase,
    transcriptionPath: row.transcription_path,
    transcriptionEngine: isVoiceEngineId(row.transcription_engine)
      ? row.transcription_engine
      : null,
    matchedAt: row.matched_at,
  }));
}
