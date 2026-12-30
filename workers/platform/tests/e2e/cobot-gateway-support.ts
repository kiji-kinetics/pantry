import type { CobotReport } from "@kiji-kinetics/control-api";
import { isRecord } from "@kiji-kinetics/std";

import { GatewayRelayPump, shopGatewayAdapter } from "./gateway-relay-support";

/**
 * Plan 24 S3: the real shop gateway and the cobot controller simulator
 * behind a journey's socket (`gateway-relay-support.ts`).
 */

/** `cobot/start {timeScale}`, `cobot/control {line}` or `cobot/hello {damaged}`. */
export function cobotSession(
  path: "start" | "control" | "hello",
  home: string,
  body: Record<string, unknown> = {},
): Promise<Record<string, unknown>> {
  return shopGatewayAdapter(`cobot/${path}`, home, body);
}

/** The answer of the controller's control port. */
export async function controllerControl(
  home: string,
  line: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const { answer } = await cobotSession("control", home, { line });
  if (!isRecord(answer)) throw new Error(JSON.stringify(answer));
  return answer;
}

/** The relay pump of a cobot session, with the reports of each dispatch. */
export class CobotGatewayPump extends GatewayRelayPump {
  /** The relay's reports of one dispatch, in order. */
  reports(requestId: string): CobotReport[] {
    return this.fromRelay.filter(
      (message): message is CobotReport =>
        message.type === "cobot_report" && message.requestId === requestId,
    );
  }
}
