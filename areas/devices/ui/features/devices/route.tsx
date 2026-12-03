import React from "react";
import {
  DEVICE_STATIONS,
  type DeviceAlertSetting,
  type DeviceHistoryEntry,
  type DeviceKind,
  type DeviceView,
} from "@kiji-kinetics/control-api";

import { cancelDialog, syncDialog } from "@kiji-kinetics/ui/dialog";
import { useLanguage, useMessages } from "@kiji-kinetics/ui/language";
import {
  Notice,
  PageSkeleton,
  RecoverableError,
} from "@kiji-kinetics/ui/page-components";
import {
  Button,
  ButtonLink,
  EmptyState,
  useLatestRead,
  useMutation,
} from "@kiji-kinetics/ui/index";
import { workspacePageText } from "@kiji-kinetics/ui/page-names";
import { roleName } from "@kiji-kinetics/ui/role-names";
import {
  ShareBar,
  Sparkline,
  StateStrip,
  type SharePart,
} from "@kiji-kinetics/ui/charts";
import { Select } from "@kiji-kinetics/ui/select";
import { AddGatewayDialog } from "./add-gateway";
import {
  DEVICES_MESSAGES,
  type DevicesWords,
  type RoleAction,
} from "./devices-messages";
import { DeviceDrawer, StatusLine } from "./drawer";
import {
  readAlertSetting,
  readDeviceHistory,
  readDevices,
  writeAlertSetting,
} from "./requests";
import {
  clockTime,
  currentWork,
  deviceStatus,
  hardwareLabel,
  historyLine,
  historyStrip,
  kindLabel,
  lastHeard,
  stationLabel,
  readingText,
} from "./status";
import "./devices.css";

/**
 * The Devices page (Plan 85): one list of the shop's screens, Macs, payment
 * terminals, gateways and the devices behind them. A row opens its facts in a
 * drawer. Gateways and kitchen devices are managed here. The other kinds link
 * to the page that manages them. The page has no motion control: emergency stop
 * stays on the machine.
 */

export type DevicePagePaths = Readonly<{
  menus: string;
  terminals: string;
  chat: string;
}>;

export type MemberRole = "owner" | "admin" | "operator" | "viewer";

type Filter = "all" | "attention";
type RoleRequest = Readonly<{
  action: RoleAction;
  need: "operator" | "admin";
}>;

const REFRESH_MS = 15_000;
/** A gateway sends one sample a minute, so the charts read one time a minute. */
const HISTORY_REFRESH_MS = 60_000;
const WAITING_REFRESH_MS = 3_000;
/** The kinds that the page groups by kind, after the stations. */
const OTHER_KINDS = [
  "gateway",
  "menu_screen",
  "shop_mac",
  "payment_terminal",
] as const;

function kindItems(
  words: DevicesWords,
): readonly Readonly<{ value: string; label: string }>[] {
  return [
    { value: "all", label: words.page.allKinds },
    ...["kitchen_device" as const, ...OTHER_KINDS].map((kind) => ({
      value: kind,
      label: kindLabel(kind),
    })),
  ];
}

export function DevicesRoute(
  props: Readonly<{
    organisationId: string;
    role: MemberRole;
    pagePaths: DevicePagePaths;
  }>,
): React.ReactNode {
  const { organisationId, role, pagePaths } = props;
  const language = useLanguage();
  const words = DEVICES_MESSAGES[language];
  const [filter, setFilter] = React.useState<Filter>("all");
  const [query, setQuery] = React.useState("");
  const [kind, setKind] = React.useState<DeviceKind | "all">("all");
  const [location, setLocation] = React.useState("all");
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [adding, setAdding] = React.useState(false);
  const [settings, setSettings] = React.useState(false);
  const [roleRequest, setRoleRequest] = React.useState<RoleRequest | null>(
    null,
  );
  const [message, setMessage] = React.useState<string | null>(null);
  // While the Add gateway dialog waits for a gateway, the page reads more often.
  const [waiting, setWaiting] = React.useState(false);
  const readList = React.useCallback(
    (signal: AbortSignal) => readDevices(organisationId, signal),
    [organisationId],
  );
  const {
    read: loaded,
    reload,
    retry,
  } = useLatestRead(readList, {
    everyMs: waiting ? WAITING_REFRESH_MS : REFRESH_MS,
    pauseWhenHidden: true,
  });
  const refresh = React.useCallback(() => {
    void reload();
  }, [reload]);
  // The history is for an operator. A viewer gets the list with no chart.
  const mayReadHistory = role !== "viewer";
  const readHistory = React.useCallback(
    (signal: AbortSignal) =>
      mayReadHistory
        ? readDeviceHistory(organisationId, signal)
        : Promise.resolve(null),
    [organisationId, mayReadHistory],
  );
  const { read: historyRead } = useLatestRead(readHistory, {
    everyMs: HISTORY_REFRESH_MS,
    pauseWhenHidden: true,
  });
  const history = React.useMemo(
    () =>
      new Map<string, DeviceHistoryEntry>(
        historyRead.kind === "ready" && historyRead.value !== null
          ? historyRead.value.devices.map((entry) => [entry.deviceId, entry])
          : [],
      ),
    [historyRead],
  );

  if (loaded.kind === "loading")
    return <PageSkeleton label={words.page.loading} />;
  if (loaded.kind === "failed")
    return (
      <RecoverableError
        message={words.page.readFailed}
        action={<Button onClick={() => void retry()}>{words.tryAgain}</Button>}
      />
    );

  const { devices, unavailableKinds } = loaded.value;
  const attention = devices.filter((device) => device.needsAttention).length;
  const needle = query.trim().toLowerCase();
  const shown = devices.filter(
    (device) =>
      (filter === "all" || device.needsAttention) &&
      (kind === "all" || device.kind === kind) &&
      (location === "all" || locationOf(device, devices) === location) &&
      (needle === "" || searchText(device).includes(needle)),
  );
  const selected =
    devices.find((device) => device.deviceId === selectedId) ?? null;
  const mayAdd = role === "owner" || role === "admin";
  const kinds = kindItems(words);
  const addButton = (
    <Button
      variant="primary"
      onClick={() => {
        if (mayAdd) setAdding(true);
        else setRoleRequest({ action: "addGateway", need: "admin" });
      }}
    >
      {words.addGateway}
    </Button>
  );
  const dialogs = (
    <>
      <DeviceDrawer
        device={selected}
        history={
          selected === null ? null : (history.get(selected.deviceId) ?? null)
        }
        organisationId={organisationId}
        role={role}
        snapshotsEnabled={loaded.value.snapshotsEnabled}
        pagePaths={pagePaths}
        close={() => setSelectedId(null)}
        changed={(text) => {
          setMessage(text);
          refresh();
        }}
        askRole={(action, need) => setRoleRequest({ action, need })}
      />
      <AddGatewayDialog
        open={adding}
        organisationId={organisationId}
        list={loaded.value}
        close={() => setAdding(false)}
        refresh={refresh}
        waiting={setWaiting}
      />
      <AlertSettingsDialog
        open={settings}
        organisationId={organisationId}
        close={() => setSettings(false)}
        saved={() => {
          setSettings(false);
          setMessage(words.page.alertTimesSaved);
        }}
      />
      <RoleDialog
        request={roleRequest}
        role={role}
        close={() => setRoleRequest(null)}
      />
    </>
  );
  const notices = (
    <>
      {unavailableKinds.length === 0 ? null : (
        <Notice tone="warning" announcement="polite">
          {words.page.unreadable(unavailableKinds)}
        </Notice>
      )}
      {loaded.stale ? (
        <Notice tone="warning" announcement="polite">
          {words.page.stale(clockTime(loaded.readAt))}
        </Notice>
      ) : null}
      {message === null ? null : (
        <Notice tone="success" announcement="polite">
          {message}
        </Notice>
      )}
    </>
  );
  if (devices.length === 0)
    return (
      <div className="devices">
        {notices}
        <EmptyState
          title={words.page.emptyTitle}
          description={words.page.emptyDescription}
          actions={
            <>
              {addButton}
              <ButtonLink to={pagePaths.menus}>
                {words.page.openPage(
                  workspacePageText("menus", language).title,
                )}
              </ButtonLink>
              <ButtonLink to={pagePaths.terminals}>
                {words.page.openPage(
                  workspacePageText("terminals", language).title,
                )}
              </ButtonLink>
            </>
          }
        />
        {dialogs}
      </div>
    );
  return (
    <div className="devices">
      <div className="devices-head">
        <p className="devices-summary">{words.page.count(devices.length)}</p>
        <div className="devices-head-actions">
          {role === "owner" || role === "admin" ? (
            <Button onClick={() => setSettings(true)}>
              {words.alertTimes}
            </Button>
          ) : null}
          {addButton}
        </div>
      </div>
      <ShareBar
        parts={fleetParts(devices, words)}
        label={`The states of the ${devices.length} devices`}
      />
      {notices}
      <div className="devices-tools">
        <div
          className="devices-segment"
          role="group"
          aria-label={words.page.filterByAttention}
        >
          <button
            type="button"
            aria-pressed={filter === "all"}
            onClick={() => setFilter("all")}
          >
            {words.page.all}
          </button>
          <button
            type="button"
            aria-pressed={filter === "attention"}
            onClick={() => setFilter("attention")}
          >
            {words.page.needsAttention}{" "}
            <span className="devices-segment-count">{attention}</span>
          </button>
        </div>
        <label className="devices-field devices-search">
          <span className="visually-hidden">{words.page.search}</span>
          <input
            type="search"
            value={query}
            placeholder={words.page.searchPlaceholder}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        {loaded.value.locations.length > 1 ? (
          <label className="devices-field devices-kind">
            <span className="visually-hidden">{words.location}</span>
            <Select.Root
              items={[
                { value: "all", label: words.page.allLocations },
                ...loaded.value.locations.map((item) => ({
                  value: item,
                  label: item,
                })),
              ]}
              value={location}
              onValueChange={(value) => {
                if (value !== null) setLocation(value);
              }}
            >
              <Select.Trigger>
                <Select.Value />
              </Select.Trigger>
              <Select.Popup>
                <Select.Item value="all">{words.page.allLocations}</Select.Item>
                {loaded.value.locations.map((item) => (
                  <Select.Item key={item} value={item}>
                    {item}
                  </Select.Item>
                ))}
              </Select.Popup>
            </Select.Root>
          </label>
        ) : null}
        <label className="devices-field devices-kind">
          <span className="visually-hidden">{words.page.kind}</span>
          <Select.Root
            items={kinds}
            value={kind}
            onValueChange={(value) => {
              if (value !== null) setKind(parseKind(value));
            }}
          >
            <Select.Trigger>
              <Select.Value />
            </Select.Trigger>
            <Select.Popup>
              {kinds.map((item) => (
                <Select.Item key={item.value} value={item.value}>
                  {item.label}
                </Select.Item>
              ))}
            </Select.Popup>
          </Select.Root>
        </label>
      </div>
      {shown.length === 0 ? (
        <EmptyState
          title={words.page.noMatchTitle}
          description={words.page.noMatchDescription}
          actions={
            <Button
              onClick={() => {
                setFilter("all");
                setQuery("");
                setKind("all");
                setLocation("all");
              }}
            >
              {words.page.clearFilters}
            </Button>
          }
        />
      ) : (
        groupsOf(shown, words).map((group) => (
          <section key={group.key} className="devices-group">
            <h2>{group.title}</h2>
            <ul className="devices-list">
              {group.rows.map((device) => (
                <li key={device.deviceId}>
                  <button
                    type="button"
                    className="devices-row"
                    aria-haspopup="dialog"
                    onClick={() => {
                      setMessage(null);
                      setSelectedId(device.deviceId);
                    }}
                  >
                    <span className="devices-identity">
                      <span className="devices-name">{device.name}</span>
                      {device.kind === "kitchen_device" ? (
                        <span className="devices-reason-flat">
                          {hardwareLabel(device)}
                        </span>
                      ) : null}
                    </span>
                    <StatusLine device={device} />
                    <span className="devices-work">{currentWork(device)}</span>
                    <RowHistory
                      device={device}
                      entry={history.get(device.deviceId) ?? null}
                    />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
      {dialogs}
    </div>
  );
}

function groupsOf(
  devices: readonly DeviceView[],
  words: DevicesWords,
): readonly Readonly<{
  key: string;
  title: string;
  rows: readonly DeviceView[];
}>[] {
  const stations = [...DEVICE_STATIONS.map((item) => item.stationId), null].map(
    (stationId) => ({
      key: stationId ?? "no-station",
      title: stationLabel(stationId),
      rows: devices.filter(
        (device) =>
          device.kind === "kitchen_device" && device.stationId === stationId,
      ),
    }),
  );
  const others = OTHER_KINDS.map((kind) => ({
    key: kind,
    title: words.groups[kind],
    rows: devices.filter((device) => device.kind === kind),
  }));
  return [...stations, ...others].filter((group) => group.rows.length > 0);
}

/** A kitchen device stands where its gateway stands. */
function locationOf(
  device: DeviceView,
  devices: readonly DeviceView[],
): string | null {
  switch (device.kind) {
    case "gateway":
      return device.locationId;
    case "payment_terminal":
      return device.name;
    case "kitchen_device": {
      const gateway = devices.find(
        (item) => item.deviceId === device.gatewayId,
      );
      return gateway?.kind === "gateway" ? gateway.locationId : null;
    }
    default:
      return null;
  }
}

function searchText(device: DeviceView): string {
  const detail =
    device.kind === "kitchen_device"
      ? `${hardwareLabel(device)} ${device.model} ${device.gatewayName}`
      : "";
  return `${device.name} ${kindLabel(device.kind)} ${detail}`.toLowerCase();
}

/** The devices by state, as the parts of the bar above the list. */
function fleetParts(
  devices: readonly DeviceView[],
  words: DevicesWords,
): readonly SharePart[] {
  // The attention part has the count of the Needs attention filter.
  const group = (device: DeviceView): "ok" | "busy" | "bad" | "muted" => {
    if (device.needsAttention) return "bad";
    const { tone } = deviceStatus(device);
    return tone === "ok" || tone === "busy" ? tone : "muted";
  };
  const count = (tone: ReturnType<typeof group>): number =>
    devices.filter((device) => group(device) === tone).length;
  const part = (
    label: string,
    partTone: NonNullable<SharePart["tone"]>,
    value: number,
  ): SharePart => ({ label, value, text: String(value), tone: partTone });
  return [
    part(words.fleet.ready, "ok", count("ok")),
    part(words.fleet.busy, "busy", count("busy")),
    part(words.fleet.needsAttention, "bad", count("bad")),
    part(words.fleet.other, "muted", count("muted")),
  ];
}

/**
 * The charts of a row: the last hour of one measure with its latest value,
 * and the states of the last 24 hours. A device with no history shows when
 * Pantry last heard it.
 */
function RowHistory(
  props: Readonly<{ device: DeviceView; entry: DeviceHistoryEntry | null }>,
): React.ReactNode {
  const { device, entry } = props;
  const words = useMessages(DEVICES_MESSAGES);
  if (entry === null)
    return (
      <>
        <span />
        <span className="devices-heard">{lastHeard(device)}</span>
      </>
    );
  const { reading } = entry;
  const latest = reading?.points[reading.points.length - 1];
  const status = deviceStatus(device).tone;
  return (
    <>
      <span className="devices-reading">
        {reading === null || latest === undefined ? null : (
          <>
            <Sparkline
              width={72}
              height={24}
              points={reading.points}
              tone={status === "bad" || status === "busy" ? status : "muted"}
            />
            <span title={reading.name}>
              {readingText(latest.value, reading.unit)}
            </span>
          </>
        )}
      </span>
      <StateStrip
        spans={historyStrip(entry.spans)}
        label={words.history.stripLabel(historyLine(entry.spans))}
      />
    </>
  );
}

function parseKind(value: string): DeviceKind | "all" {
  return value === "menu_screen" ||
    value === "shop_mac" ||
    value === "payment_terminal" ||
    value === "gateway" ||
    value === "kitchen_device"
    ? value
    : "all";
}

/** Says which role an action needs, in place, where the person asked. */
function RoleDialog(
  props: Readonly<{
    request: RoleRequest | null;
    role: MemberRole;
    close: () => void;
  }>,
): React.ReactNode {
  const { request, close } = props;
  const language = useLanguage();
  const words = DEVICES_MESSAGES[language];
  const dialog = React.useRef<HTMLDialogElement>(null);
  const open = request !== null;
  React.useEffect(() => syncDialog(dialog, open), [open]);
  return (
    <dialog
      ref={dialog}
      className="devices-add devices-add-small"
      aria-labelledby="device-role-title"
      onCancel={cancelDialog.bind(null, close)}
    >
      {request === null ? null : (
        <div className="devices-add-body">
          <h2 id="device-role-title">
            {words.role.cannot(words.roleActions[request.action])}
          </h2>
          <p className="devices-add-lead">
            {words.role.needs(
              roleName(request.need, language),
              roleName(props.role, language),
              workspacePageText("settings", language).title,
            )}
          </p>
          <div className="devices-add-foot">
            <Button variant="primary" size="lg" onClick={close}>
              {words.close}
            </Button>
          </div>
        </div>
      )}
    </dialog>
  );
}

/** Shop hours decide when an offline gateway with no task reaches Slack. */
function AlertSettingsDialog(
  props: Readonly<{
    open: boolean;
    organisationId: string;
    close: () => void;
    saved: () => void;
  }>,
): React.ReactNode {
  const { open, organisationId, close } = props;
  const dialog = React.useRef<HTMLDialogElement>(null);
  React.useEffect(() => syncDialog(dialog, open), [open]);
  return (
    <dialog
      ref={dialog}
      className="devices-add devices-add-small"
      aria-labelledby="device-alert-title"
      onCancel={cancelDialog.bind(null, close)}
    >
      {open ? (
        <AlertSettingsForm
          organisationId={organisationId}
          close={close}
          saved={props.saved}
        />
      ) : null}
    </dialog>
  );
}

/** The one write of the alert times form. */
const SAVE = "save";

function AlertSettingsForm(
  props: Readonly<{
    organisationId: string;
    close: () => void;
    saved: () => void;
  }>,
): React.ReactNode {
  const { organisationId } = props;
  const words = DEVICES_MESSAGES[useLanguage()];
  const readSetting = React.useCallback(
    (signal: AbortSignal) => readAlertSetting(organisationId, signal),
    [organisationId],
  );
  const { read: saved } = useLatestRead(readSetting);
  const [defaults] = React.useState<DeviceAlertSetting>(() => ({
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    opensAtMinute: 7 * 60,
    closesAtMinute: 19 * 60,
    offlineDelayMinutes: 5,
  }));
  // The form shows the person's own change, then the saved times, then the defaults.
  const [edited, setSetting] = React.useState<DeviceAlertSetting | null>(null);
  const setting =
    edited ?? (saved.kind === "ready" ? saved.value : null) ?? defaults;
  const save = useMutation((next: DeviceAlertSetting, idempotencyKey: string) =>
    writeAlertSetting(organisationId, next, idempotencyKey),
  );
  const saving = save.state(SAVE);
  return (
    <form
      className="devices-add-body"
      onSubmit={(event) => {
        event.preventDefault();
        void save.run(SAVE, setting).then((outcome) => {
          if (outcome.kind === "done") props.saved();
        });
      }}
    >
      <h2 id="device-alert-title">{words.alertTimes}</h2>
      <p className="devices-add-lead">{words.alerts.lead}</p>
      <label className="devices-field">
        {words.alerts.timeZone}
        <input
          required
          value={setting.timeZone}
          onChange={(event) =>
            setSetting({ ...setting, timeZone: event.target.value })
          }
        />
      </label>
      <div className="devices-add-pair">
        <label className="devices-field">
          {words.alerts.shopOpens}
          <input
            type="time"
            required
            value={minuteText(setting.opensAtMinute)}
            onChange={(event) =>
              setSetting({
                ...setting,
                opensAtMinute: minuteOf(event.target.value),
              })
            }
          />
        </label>
        <label className="devices-field">
          {words.alerts.shopCloses}
          <input
            type="time"
            required
            value={minuteText(setting.closesAtMinute)}
            onChange={(event) =>
              setSetting({
                ...setting,
                closesAtMinute: minuteOf(event.target.value),
              })
            }
          />
        </label>
      </div>
      <label className="devices-field">
        {words.alerts.delay}
        <input
          type="number"
          required
          min={1}
          max={120}
          value={setting.offlineDelayMinutes}
          onChange={(event) =>
            setSetting({
              ...setting,
              offlineDelayMinutes: Number(event.target.value),
            })
          }
        />
      </label>
      {saving.kind === "failed" ? (
        <p className="error-text" role="alert">
          {words.alerts.saveFailed}
        </p>
      ) : null}
      <div className="devices-add-foot">
        <Button variant="link" onClick={props.close}>
          {words.cancel}
        </Button>
        <Button
          variant="primary"
          size="lg"
          type="submit"
          disabled={saving.kind === "running"}
        >
          {words.save}
        </Button>
      </div>
    </form>
  );
}

function minuteText(minute: number): string {
  const hours = String(Math.floor(minute / 60)).padStart(2, "0");
  const minutes = String(minute % 60).padStart(2, "0");
  return `${hours}:${minutes}`;
}

function minuteOf(text: string): number {
  const [hours, minutes] = text.split(":").map(Number);
  return (hours ?? 0) * 60 + (minutes ?? 0);
}
