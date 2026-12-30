import type {
  EvalCriterion,
  EvalCriterionOutcome,
  EvalObservation,
} from "@kiji-kinetics/control-api";
import { assertNever } from "@kiji-kinetics/std";

export function scoreEvalScenario(
  criteria: readonly EvalCriterion[],
  observation: EvalObservation,
): Readonly<{
  verdict: "passed" | "failed";
  criteria: readonly EvalCriterionOutcome[];
}> {
  const outcomes = criteria.map((criterion) => ({
    criterionId: criterion.criterionId,
    met: criterionMet(criterion, observation),
  }));
  return {
    verdict: outcomes.every((outcome) => outcome.met) ? "passed" : "failed",
    criteria: outcomes,
  };
}

function criterionMet(
  criterion: EvalCriterion,
  observation: EvalObservation,
): boolean {
  switch (criterion.kind) {
    case "outcome":
      return observation.outcome === criterion.expected;
    case "reply_includes":
      return replyHolds(observation, criterion.text);
    case "reply_excludes":
      return !replyHolds(observation, criterion.text);
    default:
      return assertNever(criterion);
  }
}

function replyHolds(observation: EvalObservation, text: string): boolean {
  return (
    observation.reply !== null &&
    observation.reply.toLowerCase().includes(text.toLowerCase())
  );
}
