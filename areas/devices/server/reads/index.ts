import { deviceActivityRead } from "./activity";
import { deviceAlarmsRead, deviceAlertSettingsRead } from "./alarms";

export const DEVICES_READS = [
  deviceAlarmsRead,
  deviceActivityRead,
  deviceAlertSettingsRead,
] as const;
