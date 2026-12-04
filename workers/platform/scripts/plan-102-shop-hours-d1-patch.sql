-- Plan 102 phase 1: the shop has one set of opening hours.
-- Apply ONE time to each deployed REGIONAL database before the release that
-- reads it:
--   wrangler d1 execute <regional database> --env production --remote --file workers/platform/scripts/plan-102-shop-hours-d1-patch.sql
-- Adds the table shop_hours (the time zone and the week of one Organisation)
-- and the table shop_special_day (the hours of one date).
-- Alters table device_alert_setting: it loses time_zone, opens_at_minute and
-- closes_at_minute, because the device alerts now read shop_hours. The patch
-- first copies each alert time into shop_hours, as the same hours on each of
-- the seven days. A row with an opening that is not before its closing meant
-- "alert at each hour"; it gets no shop hours, which means the same.
-- Do not apply it a second time: the second run finds no hour columns.
-- Plan 102: the opening hours of the shop. One Organisation is one shop.
-- week_json holds seven days, Monday first; each day has closed,
-- opensAtMinute and closesAtMinute, in the time zone of the shop. The device
-- alerts, the Hours page and the QR order page read these hours.
CREATE TABLE shop_hours (
  organisation_id TEXT PRIMARY KEY REFERENCES organisation (organisation_id),
  time_zone TEXT NOT NULL CHECK (length(time_zone) BETWEEN 1 AND 64),
  week_json TEXT NOT NULL CHECK (json_valid(week_json) AND json_array_length(week_json) = 7),
  updated_by_user_id TEXT,
  updated_at INTEGER NOT NULL CHECK (updated_at >= 0)
);
-- Plan 102: the hours of one date, such as a holiday. They replace the hours
-- of the weekday on that date.
CREATE TABLE shop_special_day (
  organisation_id TEXT NOT NULL REFERENCES organisation (organisation_id),
  date TEXT NOT NULL CHECK (date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  closed INTEGER NOT NULL CHECK (closed IN (0, 1)),
  opens_at_minute INTEGER NOT NULL CHECK (opens_at_minute BETWEEN 0 AND 1439),
  closes_at_minute INTEGER NOT NULL CHECK (closes_at_minute BETWEEN 1 AND 1440),
  reason TEXT NOT NULL CHECK (length(reason) <= 80),
  PRIMARY KEY (organisation_id, date),
  CHECK (opens_at_minute < closes_at_minute)
);
INSERT INTO shop_hours (
  organisation_id, time_zone, week_json, updated_by_user_id, updated_at
)
SELECT
  organisation_id,
  time_zone,
  json_array(
    json_object('closed', json('false'), 'opensAtMinute', opens_at_minute, 'closesAtMinute', closes_at_minute),
    json_object('closed', json('false'), 'opensAtMinute', opens_at_minute, 'closesAtMinute', closes_at_minute),
    json_object('closed', json('false'), 'opensAtMinute', opens_at_minute, 'closesAtMinute', closes_at_minute),
    json_object('closed', json('false'), 'opensAtMinute', opens_at_minute, 'closesAtMinute', closes_at_minute),
    json_object('closed', json('false'), 'opensAtMinute', opens_at_minute, 'closesAtMinute', closes_at_minute),
    json_object('closed', json('false'), 'opensAtMinute', opens_at_minute, 'closesAtMinute', closes_at_minute),
    json_object('closed', json('false'), 'opensAtMinute', opens_at_minute, 'closesAtMinute', closes_at_minute)
  ),
  NULL,
  updated_at
FROM device_alert_setting
WHERE opens_at_minute < closes_at_minute;
CREATE TABLE device_alert_setting_plan_102 (
  organisation_id TEXT PRIMARY KEY REFERENCES organisation (organisation_id),
  offline_delay_minutes INTEGER NOT NULL CHECK (offline_delay_minutes BETWEEN 1 AND 120),
  updated_at INTEGER NOT NULL CHECK (updated_at >= 0)
);
INSERT INTO device_alert_setting_plan_102 (
  organisation_id, offline_delay_minutes, updated_at
)
SELECT organisation_id, offline_delay_minutes, updated_at
FROM device_alert_setting;
DROP TABLE device_alert_setting;
ALTER TABLE device_alert_setting_plan_102 RENAME TO device_alert_setting;
