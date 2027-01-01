import {
  CODE_WORD,
  ISO_TIME,
  isoTimeOrNull,
  oneOf,
  orNull,
  RECORD_ID,
  writtenText,
} from "@kiji-kinetics/operations/read";
import { Type } from "typebox";

type ChannelRuntime =
  | Readonly<{ kind: "none" | "unreachable" }>
  | Readonly<{
      kind: "read";
      status: Readonly<{
        disabledAt: number | null;
        processing:
          | Readonly<{
              kind: "waiting" | "scheduled" | "evaluating" | "processing";
            }>
          | Readonly<{
              kind: "paused";
              reason: Readonly<{ kind: string }>;
              pausedAt: number;
            }>;
      }>;
    }>;

export const CHANNEL_AGENT = {
  agent: orNull(
    Type.Object({
      agentId: RECORD_ID,
      name: orNull(writtenText("member", 120)),
    }),
  ),
  agentWork: oneOf([
    "none",
    "did_not_answer",
    "waiting",
    "scheduled",
    "evaluating",
    "processing",
    "paused",
    "off",
  ]),
  pausedBecause: orNull(CODE_WORD),
  pausedMessageId: orNull(RECORD_ID),
  pausedAt: orNull(ISO_TIME),
} as const;

export function channelWork(runtime: ChannelRuntime) {
  if (runtime.kind !== "read")
    return {
      agentWork:
        runtime.kind === "unreachable"
          ? ("did_not_answer" as const)
          : ("none" as const),
      pausedBecause: null,
      pausedAt: null,
    };
  const { disabledAt, processing } = runtime.status;
  const paused = processing.kind === "paused" ? processing : null;
  return {
    agentWork: disabledAt === null ? processing.kind : ("off" as const),
    pausedBecause: paused?.reason.kind ?? null,
    pausedAt: isoTimeOrNull(paused?.pausedAt),
  };
}

export function installedAgent(
  installationId: string | null,
  names: ReadonlyMap<string, string>,
) {
  return installationId === null
    ? null
    : { agentId: installationId, name: names.get(installationId) ?? null };
}
