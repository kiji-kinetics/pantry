import type { CobotReport } from "@kiji-kinetics/control-api";
import { isRecord } from "@kiji-kinetics/std";

import { GatewayRelayPump, shopGatewayAdapter } from "./gateway-relay-support";

export function cobotSession(
  path: "start" | "control" | "hello",
  home: string,
  body: Record<string, unknown> = {},
): Promise<Record<string, unknown>> {
  return shopGatewayAdapter(`cobot/${path}`, home, body);
}

export async function controllerControl(
  home: string,
  line: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const { answer } = await cobotSession("control", home, { line });
  if (!isRecord(answer)) throw new Error(JSON.stringify(answer));
  return answer;
}

export class CobotGatewayPump extends GatewayRelayPump {
  reports(requestId: string): CobotReport[] {
    return this.fromRelay.filter(
      (message): message is CobotReport =>
        message.type === "cobot_report" && message.requestId === requestId,
    );
  }
}
