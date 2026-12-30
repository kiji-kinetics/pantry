import { requireActiveOrganisationActor } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { BakeRunState } from "@kiji-kinetics/kitchen-control-api";
import {
  defineOperation,
  refused,
  type OperationCard,
  type OperationCardContext,
  type OperationContext,
  type OperationRefusal,
  type OperationRefused,
  type OperationRun,
  type Words,
} from "@kiji-kinetics/operations/operation";
import { Type, type Static } from "typebox";
import type { KitchenOrganisationActor } from "../actors/organisation-kitchen-rpc";
import type { BakeCommandError } from "../bakes/rules";
import { bakeWords as words } from "./texts";

/**
 * The pause, the resume and the stop of a bake run (Plan 24 S4, KIT-02), as
 * operations (FND-12). The Organisation Actor runs each step, as it runs a
 * click on the Slack card of the run: the role check and the state rules of
 * the run are the same for each caller. No operation starts a run, settles a
 * hold or checks the pieces: a person does that on the Bakes page.
 */

const runInput = Type.Object(
  { proposalId: Type.String({ pattern: "^bake_[a-f0-9]{24}$" }) },
  { additionalProperties: false },
);

type RunInput = Static<typeof runInput>;

const runOutcome = Type.Object(
  {
    /** False: the run had this state already, and nothing was sent. */
    changed: Type.Boolean(),
    /** The cobots of the run, and how many of them hold its pause now. */
    cobots: Type.Integer({ minimum: 0 }),
    pausedByRun: Type.Integer({ minimum: 0 }),
  },
  { additionalProperties: false },
);

type RunOutcome = Static<typeof runOutcome>;

type RunRefusal =
  | "bake_proposal_missing"
  | "bake_proposal_not_approved"
  | "bake_run_missing"
  | "bake_run_shadow"
  | "bake_run_not_running"
  | "bake_run_not_paused"
  | "bake_run_ended"
  | "bake_run_refused";

const READ_RUN =
  "Call bake_run_read, and tell the person the state of the run.";

const RUN_REFUSALS: Readonly<Record<RunRefusal, OperationRefusal>> = {
  bake_proposal_missing: {
    status: 404,
    words: words("This bake proposal does not exist."),
    agent: "Use a proposalId from bake_read proposals.",
  },
  bake_proposal_not_approved: {
    status: 409,
    words: words("Only an approved proposal has a bake run."),
    agent: "Use an approved proposal from bake_read proposals.",
  },
  bake_run_missing: {
    status: 409,
    words: words("This proposal's bake run has not started."),
    agent: "A person starts the run on the Bakes page. Tell the person.",
  },
  bake_run_shadow: {
    status: 409,
    words: words(
      "This run is in shadow mode: it sends nothing to the devices. Pause or stop the cobots at their teach pendant, or stop watching the run.",
    ),
  },
  bake_run_not_running: {
    status: 409,
    words: {
      en: "The run has ended; only a running or held run pauses.",
      ja: "この実行は終了しています。実行中または保留中の実行だけを一時停止できます。",
    },
    agent: READ_RUN,
  },
  bake_run_not_paused: {
    status: 409,
    words: words("The run is not paused."),
    agent: READ_RUN,
  },
  bake_run_ended: {
    status: 409,
    words: words("The run has ended."),
    agent: READ_RUN,
  },
  bake_run_refused: {
    status: 409,
    words: {
      en: "The bake run did not take this step. Nothing changed.",
      ja: "この実行はこの操作を受け付けませんでした。何も変更していません。",
    },
    agent: READ_RUN,
  },
};

const STATE_WORDS: Readonly<Record<BakeRunState, Words>> = {
  not_started: { en: "Not started", ja: "未開始" },
  running: { en: "Running", ja: "実行中" },
  paused: { en: "Paused", ja: "一時停止中" },
  held: { en: "Held", ja: "保留中" },
  completed: { en: "Completed", ja: "完了" },
  stopped: { en: "Stopped", ja: "停止" },
  checked: { en: "Checked", ja: "確認済み" },
};

type RunAction = "pause" | "resume" | "stop";

const AFTER: Readonly<Record<RunAction, BakeRunState>> = {
  pause: "paused",
  resume: "running",
  stop: "stopped",
};

function organisationOf({ env, scope }: OperationCardContext<Env>) {
  return requireActiveOrganisationActor<KitchenOrganisationActor>({
    env,
    organisationId: scope.organisationId,
    now: Date.now(),
  });
}

/** The state of the run today. Null: the Bakes page gave no answer. */
async function runState(
  context: OperationCardContext<Env>,
  { proposalId }: RunInput,
): Promise<BakeRunState | OperationRefused<RunRefusal> | null> {
  const organisation = await organisationOf(context);
  const run = await organisation.readBakeRun({
    organisationId: context.scope.organisationId,
    proposalId,
  });
  if (!run.ok) return null;
  return run.value === null ? refused("bake_run_missing") : run.value.state;
}

/** The refusal that the state of the run gives the step today. */
function stateRefusal(
  action: RunAction,
  state: BakeRunState,
): RunRefusal | null {
  switch (action) {
    case "pause":
      return state === "running" || state === "held" || state === "paused"
        ? null
        : "bake_run_not_running";
    case "resume":
      return state === "paused" ? null : "bake_run_not_paused";
    case "stop":
      return state === "completed" || state === "checked"
        ? "bake_run_ended"
        : null;
  }
}

/** The card of a step: the state of the run before and after it. */
function runCard(action: RunAction) {
  return async (
    context: OperationCardContext<Env>,
    input: RunInput,
  ): Promise<OperationCard<RunRefusal>> => {
    const state = await runState(context, input);
    if (state === null) throw new Error("The Bakes page gave no bake run");
    if (typeof state !== "string") return state;
    const refusal = stateRefusal(action, state);
    if (refusal !== null) return refused(refusal);
    return {
      kind: "card",
      facts: [
        {
          label: { en: "Bake run", ja: "焼成の実行" },
          before: STATE_WORDS[state],
          after: STATE_WORDS[AFTER[action]],
        },
      ],
    };
  };
}

/** The refusal of the run, by the code that its state rule gave. */
function runRefusal(error: BakeCommandError): OperationRefused<RunRefusal> {
  const code = error.run ?? error.code;
  return refused(
    code in RUN_REFUSALS ? (code as RunRefusal) : "bake_run_refused",
  );
}

/**
 * One step of a run. A step with no decision of a person is the request of
 * the agent, and the run takes only a pause from it. Each other step ran
 * after a press: on the page, or on the card of the person who asked.
 */
function runStep(action: RunAction) {
  return async (
    context: OperationContext<Env>,
    input: RunInput,
  ): Promise<OperationRun<RunOutcome, RunRefusal>> => {
    const { scope, actor } = context;
    const before = await runState(context, input);
    if (before === null) return { kind: "unavailable" };
    // A proposal with no run: the command names the exact reason.
    const organisation = await organisationOf(context);
    const done = await organisation.runBakeCommand({
      organisationId: scope.organisationId,
      command: {
        kind: "run_action",
        proposalId: input.proposalId,
        action: { kind: action },
        requester: {
          userId: actor.member.userId,
          role: actor.member.role,
          via:
            action === "pause" && actor.through === "agent"
              ? "agent"
              : "person",
        },
      },
    });
    if (!done.ok) {
      if (!("message" in done.error)) return { kind: "unavailable" };
      // A resume of a run that runs already is a second run of the same call.
      if (done.error.run === "bake_run_not_paused" && before === "running")
        return { kind: "done", outcome: await counted(context, input, false) };
      return runRefusal(done.error);
    }
    const pause = done.value.kind === "run" ? done.value.pause : null;
    return {
      kind: "done",
      outcome: {
        changed: before !== AFTER[action],
        cobots: pause?.cobots ?? 0,
        pausedByRun: pause?.pausedByRun ?? 0,
      },
    };
  };
}

/** The cobots of the run, from its record. */
async function counted(
  context: OperationCardContext<Env>,
  { proposalId }: RunInput,
  changed: boolean,
): Promise<RunOutcome> {
  const organisation = await organisationOf(context);
  const run = await organisation.readBakeRun({
    organisationId: context.scope.organisationId,
    proposalId,
  });
  const cobots =
    run.ok && run.value !== null
      ? run.value.devices.filter((device) => device.role === "cobot")
      : [];
  return {
    changed,
    cobots: cobots.length,
    pausedByRun: cobots.filter((device) => device.pausedByRun).length,
  };
}

const subject = ({ proposalId }: RunInput) => ({
  type: "bake_run",
  id: proposalId,
});

// The input holds the id of a proposal, and no text.
const content = {
  scope: "kitchen:bakes",
  reaches: "organisation",
  readers: "asker",
} as const;

const sameRun = ({ proposalId }: RunInput) => ({ proposalId });

export const bakeRunPause = defineOperation({
  id: "bake_run.pause",
  title: { en: "Pause a bake run", ja: "焼成の実行を一時停止" },
  description:
    "Pause one running bake run for the person who asked, as staff do on the Bakes page: no next task goes to a cobot, and the cobots of the run pause. The oven keeps its program. Use a proposalId from bake_read. " +
    "The answer counts the cobots that hold the pause of the run (pausedByRun of cobots). A cobot gets no pause from the run when it is paused on the Devices page already or is not enrolled: tell the person to check each such cobot now. bake_run_read names them. " +
    "This is not an emergency stop: tell the person that emergency stop stays on the machine.",
  input: runInput,
  outcome: runOutcome,
  refusals: RUN_REFUSALS,
  subject,
  authority: {
    capability: CAPABILITY_KEYS.bakeRunPause,
    role: "operator",
    readRole: "viewer",
  },
  content,
  // A pause starts no machine and sends nothing more, and a resume takes it
  // back. A pause must not wait for a press.
  level: 1,
  repeat: "value",
  undo: { kind: "operation", id: "bake_run.resume", input: sameRun },
  readBack: "bake_run_read",
  card: runCard("pause"),
  say: {
    en: ({ cobots, pausedByRun }) =>
      pausedByRun === cobots
        ? `The run sends no next task, and its pause reached each of its ${String(cobots)} cobots. Emergency stop stays on the machine.`
        : `The run sends no next task. Its pause reached ${String(pausedByRun)} of its ${String(cobots)} cobots, and it did NOT reach ${String(cobots - pausedByRun)}: check them now. Emergency stop stays on the machine.`,
    ja: ({ cobots, pausedByRun }) =>
      pausedByRun === cobots
        ? `次の作業は送りません。${String(cobots)}台の協働ロボットすべてが一時停止中です。非常停止は機械で行ってください。`
        : `次の作業は送りません。${String(cobots)}台のうち${String(pausedByRun)}台が一時停止中で、${String(cobots - pausedByRun)}台は停止していません。今すぐ確認してください。非常停止は機械で行ってください。`,
  },
  run: runStep("pause"),
});

const CONTROL = {
  capability: CAPABILITY_KEYS.bakeRunControl,
  role: "operator",
  readRole: "viewer",
} as const;

export const bakeRunResume = defineOperation({
  id: "bake_run.resume",
  title: { en: "Resume a bake run", ja: "焼成の実行を再開" },
  description:
    "Resume one paused bake run, as staff do on the Bakes page: the cobots that hold the pause of the run move again, and the run sends its next task. Use a proposalId from bake_read. " +
    "The person who asked confirms it on a card: machines move after it. Ask the person to look at the machines first. A run that is held needs a person at the machine: you cannot settle a hold.",
  input: runInput,
  outcome: runOutcome,
  refusals: RUN_REFUSALS,
  subject,
  authority: CONTROL,
  content,
  // Machines move after a resume.
  level: 2,
  repeat: "value",
  undo: { kind: "operation", id: "bake_run.pause", input: sameRun },
  readBack: "bake_run_read",
  card: runCard("resume"),
  say: {
    en: ({ changed }) =>
      changed ? "The bake run runs again." : "The bake run runs already.",
    ja: ({ changed }) =>
      changed ? "焼成の実行を再開しました。" : "焼成はすでに実行中です。",
  },
  run: runStep("resume"),
});

export const bakeRunStop = defineOperation({
  id: "bake_run.stop",
  title: { en: "Stop a bake run", ja: "焼成の実行を停止" },
  description:
    "Stop one bake run for good, as staff do on the Bakes page: each device with an open task gets the stop of its controller, the proposal ends, and the stock does not change. A stopped run does not start again. Use a proposalId from bake_read. " +
    "The person who asked confirms it on a card. To hold a run for a moment, use bake_run_pause. This is not an emergency stop: emergency stop stays on the machine.",
  input: runInput,
  outcome: runOutcome,
  refusals: RUN_REFUSALS,
  subject,
  authority: CONTROL,
  content,
  // A stopped run does not start again.
  level: 2,
  repeat: "value",
  undo: { kind: "final" },
  readBack: "bake_run_read",
  card: runCard("stop"),
  say: {
    en: ({ changed }) =>
      changed
        ? "The bake run is stopped. Nothing was added to the stock."
        : "The bake run was stopped already.",
    ja: ({ changed }) =>
      changed
        ? "焼成の実行を停止しました。在庫は変わっていません。"
        : "焼成の実行はすでに停止しています。",
  },
  run: runStep("stop"),
});
