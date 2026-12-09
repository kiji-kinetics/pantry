// Sous Chef answers in the language that a person chose for Kiji Pantry
// (Plan 101, D8): in the Portal chat and in Slack. The choice is the
// `language` preference of the account menu. English is the default, and a
// person who chose nothing gets the turn that they got before.
import { env, exports } from "cloudflare:workers";
import { http, type HttpResponseResolver } from "msw";
import { expect, it } from "vitest";
import {
  newConversationId,
  parseUserPreferenceDocument,
  type ConversationId,
} from "@kiji-kinetics/control-api";
import type { Language } from "@kiji-kinetics/std/language";
import { isRecord } from "@kiji-kinetics/std";
import {
  issueControlSession,
  type IssuedControlSession,
} from "@kiji-kinetics/tenancy/data/control-plane";

import { finished } from "./chat-journey-support";
import { answers } from "./chat-permission-support";
import { commerceHeaders } from "./commerce-support";
import {
  createConversation,
  installMemoryFixture,
  post,
  type Member,
} from "./memory-support";
import { network } from "./network";
import {
  ROOT_TS,
  SLACK_ACTOR_USER_ID,
  installSlackActorFixture,
  openRouterText,
  requiredUserId,
  sendSlack,
  slackSimulator,
  threadAnswers,
} from "./slack-journey-support";

const ENGLISH_ANSWER = "Twenty croissants are planned for today.";
const JAPANESE_ANSWER = "本日のクロワッサンは20個の予定です。";

/** What the model received for one message, and what the person read. */
type Turn = Readonly<{
  person: string;
  chosenLanguage: Language;
  message: string;
  modelToldLanguage: string | null;
  answer: string | undefined;
}>;

/**
 * The Portal chat. The owner chooses 日本語 in the account menu and sends a
 * short message with an English product name: the turn tells the model her
 * language, and she reads a Japanese answer. A second person of the same
 * shop chose nothing and still reads English. The owner goes back to
 * English, and her next turn carries no language.
 */
it(
  "answers a person in the language that they chose for Kiji Pantry, in the Portal chat",
  { timeout: 240_000 },
  async (): Promise<void> => {
    const { author, reviewer, route, paths } = await installMemoryFixture();
    const requests: string[] = [];
    network.use(
      http.post(
        "https://openrouter.ai/api/v1/chat/completions",
        answerAsToldPortal.bind(null, requests),
      ),
    );
    const turns: Turn[] = [];
    const ask = async (
      person: Member,
      name: string,
      chosenLanguage: Language,
      conversationId: ConversationId,
      label: string,
      message: string,
    ): Promise<Turn> => {
      const sent = await post(person, paths.chat, {
        kind: "message",
        conversationId,
        requestId: `request_${conversationId}_${label}`,
        model: route.model,
        text: message,
        browserContext: { kind: "unavailable" },
      });
      expect(sent.status, await sent.clone().text()).toBe(200);
      await finished(person, conversationId);
      const turn: Turn = {
        person: name,
        chosenLanguage,
        message,
        modelToldLanguage: languageNote(latestUserText(requests)),
        answer: (await answers(person, conversationId)).at(-1),
      };
      turns.push(turn);
      return turn;
    };

    const ownerChat = newConversationId();
    await createConversation(author, ownerChat, route);
    // No choice: the turn is the turn of before, and the answer is English.
    expect(
      await ask(author, "owner", "en", ownerChat, "first", "croissant today?"),
    ).toMatchObject({ modelToldLanguage: null, answer: ENGLISH_ANSWER });

    // The owner chooses 日本語 in the account menu.
    await chooseLanguage(author.session, "ja");
    const japanese = await ask(
      author,
      "owner",
      "ja",
      ownerChat,
      "second",
      "croissant 20?",
    );
    expect(japanese.modelToldLanguage).toBe("Japanese");
    expect(japanese.answer).toBe(JAPANESE_ANSWER);

    // The choice is the owner's own: the admin of the shop reads English.
    const adminChat = newConversationId();
    await createConversation(reviewer, adminChat, route);
    expect(
      await ask(reviewer, "admin", "en", adminChat, "first", "croissant 20?"),
    ).toMatchObject({ modelToldLanguage: null, answer: ENGLISH_ANSWER });

    // English again: the next turn of the same chat carries no language.
    await chooseLanguage(author.session, "en");
    expect(
      await ask(author, "owner", "en", ownerChat, "third", "and tomorrow?"),
    ).toMatchObject({ modelToldLanguage: null, answer: ENGLISH_ANSWER });

    await writeArtifact("portal-chat", turns);
  },
);

/**
 * Slack. The person that the Slack account links to chooses 日本語 in the
 * Portal. The next reply in a thread that already runs tells the model the
 * language, and the post in the thread is Japanese. The thread keeps its
 * Session: the language is part of the turn, not of the instructions that
 * the thread started with.
 */
it(
  "answers a Slack message in the language that its linked person chose in the Portal",
  { timeout: 240_000 },
  async (): Promise<void> => {
    await installSlackActorFixture();
    const requests: string[] = [];
    const slack = slackSimulator();
    network.use(
      http.post(
        "https://openrouter.ai/api/v1/chat/completions",
        answerAsToldSlack.bind(null, requests),
      ),
      slack.handler,
    );
    const turns: Turn[] = [];
    const ask = async (
      chosenLanguage: Language,
      eventId: string,
      messageTs: string,
      message: string,
    ): Promise<Turn> => {
      const posts = threadAnswers(slack.messages, ROOT_TS).length;
      await sendSlack(eventId, messageTs, message);
      await expect
        .poll(() => threadAnswers(slack.messages, ROOT_TS).length, {
          timeout: 60_000,
          interval: 100,
        })
        .toBe(posts + 1);
      const turn: Turn = {
        person: "operator",
        chosenLanguage,
        message,
        modelToldLanguage: languageNote(latestUserText(requests)),
        answer: threadAnswers(slack.messages, ROOT_TS).at(-1),
      };
      turns.push(turn);
      return turn;
    };

    expect(
      await ask("en", "Ev_LANGUAGE_ROOT", ROOT_TS, "<@U0PANTRY> croissant?"),
    ).toMatchObject({ modelToldLanguage: null, answer: ENGLISH_ANSWER });

    await chooseLanguage(
      await issueControlSession({
        db: env.DB,
        userId: requiredUserId(SLACK_ACTOR_USER_ID),
        now: Date.now(),
        ttlMs: 30 * 60 * 1_000,
      }),
      "ja",
    );
    const japanese = await ask(
      "ja",
      "Ev_LANGUAGE_REPLY",
      "1787500000.000002",
      "croissant 20?",
    );
    expect(japanese.modelToldLanguage).toBe("Japanese");
    expect(japanese.answer).toBe(JAPANESE_ANSWER);

    await writeArtifact("slack", turns);
  },
);

/** The person saves a language, as the account menu does. */
async function chooseLanguage(
  session: IssuedControlSession,
  language: Language,
): Promise<void> {
  const url = "https://localhost/v1/control/user/preferences/language";
  const read = await exports.default.fetch(url, {
    headers: commerceHeaders(session),
  });
  const current = parseUserPreferenceDocument(await read.json());
  if (!current.ok) throw new Error("The language preference is missing");
  const saved = await exports.default.fetch(url, {
    method: "PATCH",
    headers: commerceHeaders(session),
    body: JSON.stringify({
      expectedUserId: session.session.userId,
      expectedRevision: current.value.revision,
      command: { kind: "set_language", language },
    }),
  });
  expect(saved.status, await saved.clone().text()).toBe(200);
}

/**
 * A model that does what its turn tells it: Japanese when the newest message
 * names Japanese as the person's language, English in each other case. The
 * Portal chat reads one JSON action; Slack reads plain text.
 */
function answerAsToldPortal(
  requests: string[],
  resolver: Parameters<HttpResponseResolver>[0],
): Promise<Response> {
  return answerAsTold(requests, resolver, portalAction);
}

function answerAsToldSlack(
  requests: string[],
  resolver: Parameters<HttpResponseResolver>[0],
): Promise<Response> {
  return answerAsTold(requests, resolver, plainText);
}

function portalAction(text: string): string {
  return JSON.stringify({ kind: "reply", text });
}

function plainText(text: string): string {
  return text;
}

async function answerAsTold(
  requests: string[],
  { request }: Parameters<HttpResponseResolver>[0],
  format: (text: string) => string,
): Promise<Response> {
  const body: unknown = await request.json();
  if (!isRecord(body)) throw new Error("Invalid model request");
  requests.push(JSON.stringify(body));
  return openRouterText(
    format(
      languageNote(latestUserText(requests)) === "Japanese"
        ? JAPANESE_ANSWER
        : ENGLISH_ANSWER,
    ),
    `sous_chef_language_${String(requests.length)}`,
  );
}

/** The text of the newest user message of the newest model request. */
function latestUserText(requests: readonly string[]): string {
  const latest = requests.at(-1);
  if (latest === undefined) throw new Error("The model received no request");
  const body: unknown = JSON.parse(latest);
  const messages =
    isRecord(body) && Array.isArray(body.messages) ? body.messages : [];
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message: unknown = messages[index];
    if (!isRecord(message) || message.role !== "user") continue;
    if (typeof message.content === "string") return message.content;
    return (Array.isArray(message.content) ? message.content : [])
      .map((part: unknown) =>
        isRecord(part) && typeof part.text === "string" ? part.text : "",
      )
      .join("\n");
  }
  throw new Error("The model request has no user message");
}

/** The language that Pantry's line of a turn names, or null without a line. */
function languageNote(turnText: string): string | null {
  return (
    /Kiji Pantry note: this person chose (\w+) as their language\./u.exec(
      turnText,
    )?.[1] ?? null
  );
}

async function writeArtifact(
  surface: string,
  turns: readonly Turn[],
): Promise<void> {
  const written = await env.JOURNEY_ARTIFACTS.fetch(
    `http://artifacts/plan-101/sous-chef-language-${surface}.json`,
    { method: "PUT", body: JSON.stringify({ surface, turns }, null, 2) },
  );
  expect(written.status).toBe(200);
}
