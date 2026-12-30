import { workspacePortalUrl } from "./portal-links";
import type { Env } from "@kiji-kinetics/kernel/env";

export function deviceAlertCardBlocks(
  text: string,
  devicesUrl: string | null,
): readonly Record<string, unknown>[] {
  return [
    { type: "section", text: { type: "plain_text", text, emoji: false } },
    ...(devicesUrl === null
      ? []
      : [
          {
            type: "actions",
            elements: [
              {
                type: "button",
                action_id: "device_alert_open",
                text: { type: "plain_text", text: "Open Devices" },
                url: devicesUrl,
              },
            ],
          },
        ]),
  ];
}

export function devicesPortalUrl(
  env: Env,
  address: Readonly<{ organisationHandle: string; workspaceHandle: string }>,
): string {
  return workspacePortalUrl(env, address, "devices");
}
