-- Regional database patch: Plan 150, Phase 2. A device that only reports,
-- such as a sensor, opens an alert for a fault (device_fault) and for a
-- warning that stands (device_warning). SQLite cannot change a CHECK in
-- place, so the table is rebuilt: a new table, a copy of every row, a drop of
-- the old table and a rename.
--   Table device_alert: the CHECK of kind also names device_fault and
--   device_warning. Indexes device_alert_one_open and
--   device_alert_undelivered: made again, unchanged.
-- No table, trigger or view refers to device_alert.
--
-- The Platform before this release writes only the four older kinds, which
-- stay. The new Platform writes the two new kinds, so apply this patch to
-- each deployed REGIONAL database BEFORE the Platform upload:
--   wrangler d1 execute <regional database> --env production --remote --file workers/platform/scripts/plan-150-sensor-alerts-d1-patch.sql
-- A remote file runs as one unit. A second run copies the same rows again.
PRAGMA defer_foreign_keys = true;

CREATE TABLE device_alert_next (
  alert_id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisation (organisation_id),
  subject_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('gateway_offline', 'task_connection_lost', 'task_device_fault', 'task_result_unknown', 'device_fault', 'device_warning')),
  text TEXT NOT NULL,
  closed_text TEXT,
  opened_at INTEGER NOT NULL CHECK (opened_at >= 0),
  closed_at INTEGER,
  notice_delivered_at INTEGER,
  update_delivered_at INTEGER
);

INSERT INTO device_alert_next (
  alert_id, organisation_id, subject_id, kind, text, closed_text, opened_at,
  closed_at, notice_delivered_at, update_delivered_at
)
SELECT
  alert_id, organisation_id, subject_id, kind, text, closed_text, opened_at,
  closed_at, notice_delivered_at, update_delivered_at
FROM device_alert;

DROP TABLE device_alert;

ALTER TABLE device_alert_next RENAME TO device_alert;

CREATE UNIQUE INDEX device_alert_one_open
  ON device_alert (organisation_id, subject_id, kind)
  WHERE closed_at IS NULL;

CREATE INDEX device_alert_undelivered
  ON device_alert (organisation_id, notice_delivered_at, update_delivered_at);
