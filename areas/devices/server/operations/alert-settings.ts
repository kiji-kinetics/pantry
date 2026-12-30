import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  defineOperation,
  type OperationCardContext,
  type OperationContext,
  type Words,
} from "@kiji-kinetics/operations/operation";
import { Type } from "typebox";
import { DEFAULT_OFFLINE_DELAY_MINUTES } from "../alerts";
import { readDeviceAlertSetting, writeDeviceAlertSetting } from "../store";

/** The alert times of the Devices page (DEV-01), as an operation (FND-12). */

const minutes = Type.Integer({ minimum: 1, maximum: 120 });

const minutesText = (value: number): Words => ({
  en: `${String(value)} minutes`,
  ja: `${String(value)}分`,
});

async function delayOfNow({
  scope,
}: Pick<OperationCardContext<Env>, "scope">): Promise<number> {
  const saved = await readDeviceAlertSetting(
    scope.database,
    scope.organisationId,
  );
  return saved?.offlineDelayMinutes ?? DEFAULT_OFFLINE_DELAY_MINUTES;
}

export const deviceAlertSettingsSet = defineOperation({
  id: "device_alert_settings.set",
  title: {
    en: "Change the alert times of the devices",
    ja: "デバイスのアラート時間を変更",
  },
  description:
    "Set how many minutes a gateway must be offline, in shop hours, before the shop gets an alert: 1 to 120. Read device_alert_settings_read first. " +
    "A gateway counts as offline after 3 minutes of silence, so a delay below 3 acts as 3. Only when an admin or the owner asks.",
  input: Type.Object(
    { offlineDelayMinutes: minutes },
    { additionalProperties: false },
  ),
  outcome: Type.Object(
    { offlineDelayMinutes: minutes, changed: Type.Boolean() },
    { additionalProperties: false },
  ),
  refusals: {},
  subject: () => ({ type: "device_alert_settings", id: null }),
  authority: {
    capability: CAPABILITY_KEYS.deviceChange,
    role: "admin",
    readRole: "viewer",
  },
  // One number: the input holds no text.
  content: {
    scope: "devices:alert-settings",
    reaches: "organisation",
    readers: "asker",
  },
  // A longer delay tells the shop later that a fridge is not watched.
  level: 2,
  repeat: "value",
  undo: { kind: "final" },
  readBack: "device_alert_settings_read",
  card: async (
    context: OperationCardContext<Env>,
    { offlineDelayMinutes },
  ) => ({
    kind: "card",
    facts: [
      {
        label: { en: "Offline alert after", ja: "オフラインのアラートまで" },
        before: minutesText(await delayOfNow(context)),
        after: minutesText(offlineDelayMinutes),
      },
    ],
  }),
  say: {
    en: ({ changed, offlineDelayMinutes }) =>
      changed
        ? `The shop gets an offline alert after ${String(offlineDelayMinutes)} minutes.`
        : "The alert times were the same already.",
    ja: ({ changed, offlineDelayMinutes }) =>
      changed
        ? `オフラインのアラートは${String(offlineDelayMinutes)}分後に届きます。`
        : "アラート時間はすでにこの内容です。",
  },
  run: async (context: OperationContext<Env>, { offlineDelayMinutes }) => {
    const { scope } = context;
    const changed = (await delayOfNow(context)) !== offlineDelayMinutes;
    // The store writes nothing when it has the value.
    await writeDeviceAlertSetting(
      scope.database,
      scope.organisationId,
      { offlineDelayMinutes },
      context.now,
    );
    return { kind: "done", outcome: { offlineDelayMinutes, changed } };
  },
});
