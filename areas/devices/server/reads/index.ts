import { deviceActivityRead } from "./activity";
import { deviceAlarmsRead, deviceAlertSettingsRead } from "./alarms";

/** The reads of Devices (FND-12), in the order of the tool list. */
export const DEVICES_READS = [
  deviceAlarmsRead,
  deviceActivityRead,
  deviceAlertSettingsRead,
] as const;
