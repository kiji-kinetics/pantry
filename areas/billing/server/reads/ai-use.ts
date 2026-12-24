import { requireActiveOrganisationActorAtScope } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import {
  AI_PROJECT_KINDS,
  AI_USER_KINDS,
  AI_WORK,
} from "@kiji-kinetics/control-api/portal/ai-use";
import {
  AI_CURRENCIES,
  type AiCurrency,
} from "@kiji-kinetics/control-api/portal/ai-balance";
import {
  readCaseProjectNames,
  type CaseProjectName,
} from "@kiji-kinetics/conversation/projects/case-project";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  boundedList,
  defineRead,
  ISO_TIME,
  isoTime,
  oneOf,
  orNull,
  RECORD_ID,
  writtenText,
  type ReadContext,
} from "@kiji-kinetics/operations/read";
import { utcMonth } from "@kiji-kinetics/std";
import {
  listOrganisationMembers,
  roleMayConfigure,
} from "@kiji-kinetics/tenancy/data/control-plane";
import { Type } from "typebox";
import type { AiUseSum } from "../meter/ai-use-store";
import {
  chargeMicro,
  CURRENCY_WITH_NO_WALLET,
  minorOf,
} from "../prices/charge";

const PARTS = 100;
const PART = {
  answers: Type.Integer({ minimum: 0 }),
  amountMinor: Type.Integer({ minimum: 0 }),
  sharePercent: Type.Integer({ minimum: 0, maximum: 100 }),
};

/**
 * Who used Kiji AI, for what and in which project. The owner and an admin see
 * the whole shop. Another member sees their own use, so the answer belongs to
 * the person who asked.
 */
export const aiUseRead = defineRead({
  id: "ai_use.read",
  title: { en: "Use of Kiji AI", ja: "Kiji AI の利用状況" },
  description:
    "Read how much the shop used Kiji AI in a month: the answers and the money of each kind of work, each member and each project. month is this or last. of says whose use it is: an owner or an admin sees the whole shop, another member sees only their own. amountMinor is whole yen for JPY and cents for USD. amounts charged is what the shop paid. amounts price means that Kiji AI is free for this shop now, and the amounts are what the use would cost: say so. Work with no person, such as a schedule or a mail from a customer, is automatic. A project with kind closed is one that the person may not open: say only that it exists. Models of the shop's own OpenAI, Anthropic or Google account are not in it. For what is left call ai_balance_read. For the plan and the payment call billing_account_read.",
  words: {
    en: "how much AI did we use, Kiji AI use this month, who uses the AI most, AI use by member, AI use by project, which work uses the most AI, how many answers did Sous Chef give, my own AI use, AI usage last month, model use",
    ja: "AIをどれくらい使いましたか、Kiji AIの利用状況、今月のAI利用、先月のAI利用、AIを一番使っている人、メンバー別のAI利用、プロジェクト別のAI利用、どの仕事がAIを使っていますか、自分のAI利用、回答の数",
  },
  role: "viewer",
  readers: "asker",
  input: Type.Object(
    { month: oneOf(["this", "last"]) },
    { additionalProperties: false },
  ),
  subject: ({ month }) => ({ type: "ai_use", id: month }),
  view: Type.Object({
    start: ISO_TIME,
    end: ISO_TIME,
    of: oneOf(["organisation", "you"]),
    currency: oneOf(AI_CURRENCIES),
    amounts: oneOf(["charged", "price"]),
    answers: PART.answers,
    amountMinor: PART.amountMinor,
    work: Type.Object(
      boundedList(
        "list",
        Type.Object({ work: oneOf(AI_WORK), ...PART }),
        AI_WORK.length,
      ),
    ),
    members: Type.Object(
      boundedList(
        "list",
        Type.Object({
          kind: oneOf(AI_USER_KINDS),
          personId: orNull(RECORD_ID),
          name: orNull(writtenText("member", 200)),
          ...PART,
        }),
        PARTS,
      ),
    ),
    projects: Type.Object(
      boundedList(
        "list",
        Type.Object({
          kind: oneOf(AI_PROJECT_KINDS),
          projectId: orNull(RECORD_ID),
          name: orNull(writtenText("member", 200)),
          ...PART,
        }),
        PARTS,
      ),
    ),
  }),
  run: async (
    { env, scope, member, now }: ReadContext<Pick<Env, "ORGANISATION">>,
    { month },
  ) => {
    const current = utcMonth(now);
    const { start, next: end } =
      month === "this" ? current : utcMonth(current.start - 1);
    const seesAll = roleMayConfigure(member.role);
    const organisation = await requireActiveOrganisationActorAtScope({
      env,
      scope,
      now,
    });
    const use = await organisation.readAiUse({
      organisationId: scope.organisationId,
      window: { start, end, personId: seesAll ? null : member.personId },
    });
    if (!use.ok) return { kind: "unavailable" };
    const { sums, wallet } = use.value;
    const [members, projects] = await Promise.all([
      listOrganisationMembers({
        db: scope.database,
        organisationId: scope.organisationId,
      }),
      readCaseProjectNames(
        scope.database,
        { organisationId: scope.organisationId, userId: member.userId },
        [...new Set(sums.map(({ caseId }) => caseId))],
      ),
    ]);
    const names = new Map<string, string>(
      members.map(({ personId, displayName }) => [personId, displayName]),
    );
    const shares = partsOf(sums, wallet?.currency ?? null);
    return {
      kind: "found",
      view: {
        start: isoTime(start),
        end: isoTime(end),
        of: seesAll ? ("organisation" as const) : ("you" as const),
        currency: shares.currency,
        amounts: wallet === null ? ("price" as const) : ("charged" as const),
        answers: sums.reduce((all, { answers }) => all + answers, 0),
        amountMinor: shares.amountMinor,
        work: shares.by(({ work }) => ({ work })),
        members: shares.by(({ personId }) => userOf(names, personId)),
        projects: shares.by(({ caseId }) => projectOf(projects.get(caseId))),
      },
    };
  },
});

/** The people who left are one part: the use stays with the shop. */
function userOf(names: ReadonlyMap<string, string>, personId: string | null) {
  if (personId === null)
    return { kind: "automatic" as const, personId: null, name: null };
  const name = names.get(personId);
  return name === undefined
    ? { kind: "former_member" as const, personId: null, name: null }
    : { kind: "member" as const, personId, name };
}

/** The projects that the reader may not open are one part with no name. */
function projectOf(project: CaseProjectName | undefined) {
  if (project === undefined)
    return { kind: "none" as const, projectId: null, name: null };
  return project.name === null
    ? { kind: "closed" as const, projectId: null, name: null }
    : { kind: "project" as const, ...project };
}

/**
 * The money of the sums: what the wallet paid, or the price while the shop has
 * no wallet. `by` adds up the sums that name the same part. The largest amount
 * comes first.
 */
function partsOf(sums: readonly AiUseSum[], walletCurrency: AiCurrency | null) {
  const currency = walletCurrency ?? CURRENCY_WITH_NO_WALLET;
  const amountOf = (sum: AiUseSum) =>
    walletCurrency === null
      ? chargeMicro(sum.costMicrousd, currency)
      : sum.chargeMicro;
  const whole = sums.reduce((all, sum) => all + amountOf(sum), 0);
  return {
    currency,
    amountMinor: minorOf(whole, currency),
    by<Name extends object>(nameOf: (sum: AiUseSum) => Name) {
      const parts = new Map<
        string,
        { name: Name; answers: number; micro: number }
      >();
      for (const sum of sums) {
        const name = nameOf(sum);
        const key = JSON.stringify(name);
        const part = parts.get(key) ?? { name, answers: 0, micro: 0 };
        part.answers += sum.answers;
        part.micro += amountOf(sum);
        parts.set(key, part);
      }
      return {
        list: [...parts.values()]
          .sort((one, other) => other.micro - one.micro)
          .map(({ name, answers, micro }) => ({
            ...name,
            answers,
            amountMinor: minorOf(micro, currency),
            sharePercent: whole === 0 ? 0 : Math.round((micro / whole) * 100),
          })),
        more: false,
      };
    },
  };
}
