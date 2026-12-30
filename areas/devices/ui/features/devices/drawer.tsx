import React from "react";
import { Link } from "react-router";
import {
  DEVICE_STATIONS,
  VOICE_ENGINES,
  type DeviceActivity,
  type DeviceCommandName,
  type DeviceStationId,
  type DeviceView,
  type KitchenDeviceView,
} from "@kiji-kinetics/control-api";
import { DEVICE_TEXTS } from "@kiji-kinetics/control-api/texts/devices";
import { assertNever } from "@kiji-kinetics/std";
import type { Language } from "@kiji-kinetics/std/language";

import {
  Button,
  ConfirmInPlace,
  SideDrawer,
  useLatestRead,
  useMutation,
  type ConfirmInPlaceProps,
} from "@kiji-kinetics/ui/index";
import { formatLifecycle } from "@kiji-kinetics/ui/formatting";
import { useLanguage, useMessages } from "@kiji-kinetics/ui/language";
import { workspacePageText } from "@kiji-kinetics/ui/page-names";
import { StateStrip, TrendChart } from "@kiji-kinetics/ui/charts";
import { Select } from "@kiji-kinetics/ui/select";
import {
  DEVICES_MESSAGES,
  type DevicesWords,
  type RoleAction,
} from "./devices-messages";
import { LimitsSection, takesLimits } from "./limits";
import {
  readDeviceActivity,
  readDeviceSnapshots,
  sendDeviceCommand,
  snapshotImagePath,
  takeDeviceSnapshot,
  writeSnapshotsEnabled,
  type SnapshotRead,
} from "./requests";
import {
  clockTime,
  credentialLabel,
  currentWork,
  dateTime,
  deviceStatus,
  enrollmentLabel,
  hardwareLabel,
  historyLine,
  historyStrip,
  kindLabel,
  kitchenAnswer,
  lastHeard,
  modelLabel,
  stationItems,
  readingText,
  reportsOnly,
  sampleName,
  stationLabel,
  type DeviceDay,
} from "./status";
import type { DevicePagePaths, MemberRole } from "./route";

/**
 * A device's facts and actions, in a side drawer beside the list. From the
 * top: the state, the one action that the state asks for, the facts, the
 * name and station, the activity, and access (restrict and revoke).
 */

const ROLE_RANK: Readonly<Record<MemberRole, number>> = {
  viewer: 1,
  operator: 2,
  admin: 3,
  owner: 4,
};

type NeededRole = "operator" | "admin";

type Command = Readonly<{
  command: DeviceCommandName;
  body: Readonly<Record<string, unknown>>;
}>;

type DrawerProps = Readonly<{
  device: DeviceView | null;
  /** The device's last 24 hours; null when the person cannot read it. */
  history: DeviceDay | null;
  organisationId: string;
  role: MemberRole;
  snapshotsEnabled: boolean;
  pagePaths: DevicePagePaths;
  close: () => void;
  changed: (message: string) => void;
  askRole: (action: RoleAction, need: NeededRole) => void;
}>;

/** What the parts of the drawer need to send a command for one device. */
export type DeviceTools = Readonly<{
  device: DeviceView;
  busy: boolean;
  /** The text of the drawer, in the Portal's language. */
  words: DevicesWords;
  /** Runs `then` if the person has the role, or names the role it needs. */
  gate: (action: RoleAction, need: NeededRole, then: () => void) => () => void;
  allowed: (need: NeededRole) => boolean;
  /** Sends one command. It is true when the command saved. */
  send: (
    command: DeviceCommandName,
    body: Readonly<Record<string, unknown>>,
  ) => Promise<boolean>;
  changed: (message: string) => void;
}>;

export function DeviceDrawer(props: DrawerProps): React.ReactNode {
  const { device } = props;
  return (
    <SideDrawer
      open={device !== null}
      title={device?.name ?? ""}
      close={props.close}
      className="devices-drawer"
    >
      {device === null ? null : (
        <DrawerBody key={device.deviceId} {...props} device={device} />
      )}
    </SideDrawer>
  );
}

function DrawerBody(
  props: DrawerProps & Readonly<{ device: DeviceView }>,
): React.ReactNode {
  const { device, organisationId, role } = props;
  const language = useLanguage();
  const words = DEVICES_MESSAGES[language];
  // One command for this device at a time.
  const command = useMutation((sent: Command, idempotencyKey: string) =>
    sendDeviceCommand(
      organisationId,
      device.deviceId,
      sent.command,
      sent.body,
      idempotencyKey,
    ),
  );
  const sending = command.state(device.deviceId);
  const allowed = (need: NeededRole): boolean =>
    ROLE_RANK[role] >= ROLE_RANK[need];
  const tools: DeviceTools = {
    device,
    busy: sending.kind === "running",
    words,
    allowed,
    gate: (action, need, then) => () => {
      if (allowed(need)) then();
      else props.askRole(action, need);
    },
    send: async (name, body) =>
      (await command.run(device.deviceId, { command: name, body })).kind ===
      "done",
    changed: props.changed,
  };
  const managed = device.kind === "gateway" || device.kind === "kitchen_device";
  const activity = useActivity(
    organisationId,
    managed && allowed("operator") ? device : null,
  );
  const enrolled = managed && device.enrollment !== "revoked";
  const pending =
    device.kind === "kitchen_device" && device.enrollment === "pending";
  const work = currentWork(device);
  return (
    <div className="side-drawer-body devices-drawer-body">
      <p className="devices-drawer-kind">{subtitle(device, words)}</p>
      <div className="devices-answer">
        <StatusLine device={device} />
        {device.kind === "kitchen_device" ? (
          <p>{kitchenAnswer(device)}</p>
        ) : null}
        {work === "" ? null : <p>{words.drawer.currentWork(work)}</p>}
      </div>
      {device.kind === "kitchen_device" ? (
        <MainAction tools={tools} device={device} />
      ) : null}
      {sending.kind === "failed" ? (
        <p className="error-text" role="alert">
          {words.drawer.changeFailed}
        </p>
      ) : null}
      {props.history === null ? null : (
        <section className="devices-section">
          <h3>{words.history.title}</h3>
          <StateStrip
            spans={historyStrip(props.history.entry.spans, props.history.from)}
            label={words.history.stripLabel(
              historyLine(props.history.entry.spans, props.history.from),
            )}
          />
          <p>{historyLine(props.history.entry.spans, props.history.from)}</p>
        </section>
      )}
      {activity.kind === "ready" ? (
        <Readings activity={activity.value} />
      ) : null}
      {device.kind === "kitchen_device" && takesLimits(device) ? (
        <LimitsSection
          key={JSON.stringify(device.limits)}
          tools={tools}
          device={device}
          measures={
            activity.kind === "ready" ? measuresOf(activity.value.samples) : []
          }
        />
      ) : null}
      <dl className="devices-facts">
        {deviceFacts(device, words).map((fact) => (
          <div key={fact.term}>
            <dt>{fact.term}</dt>
            <dd>{fact.value}</dd>
          </div>
        ))}
      </dl>
      {enrolled && !pending ? (
        <EditForm
          key={`${device.name}:${stationOf(device) ?? ""}`}
          tools={tools}
        />
      ) : null}
      {device.kind === "kitchen_device" && device.hardware === "camera" ? (
        <CameraSnapshots
          deviceId={device.deviceId}
          organisationId={organisationId}
          enabled={props.snapshotsEnabled}
          tools={tools}
          askRole={props.askRole}
        />
      ) : null}
      {!managed ? (
        <ManageLink
          device={device}
          pagePaths={props.pagePaths}
          words={words}
          language={language}
        />
      ) : allowed("operator") ? (
        <ActivityList activity={activity} />
      ) : (
        <section className="devices-section">
          <h3>{words.drawer.activity}</h3>
          <Button
            variant="link"
            onClick={() => props.askRole("readActivity", "operator")}
          >
            {words.drawer.askActivity}
          </Button>
        </section>
      )}
      {enrolled ? <AccessSection tools={tools} /> : null}
      {managed ? (
        <p className="devices-safety">{words.drawer.emergencyStop}</p>
      ) : null}
    </div>
  );
}

export function StatusLine(
  props: Readonly<{ device: DeviceView }>,
): React.ReactNode {
  const status = deviceStatus(props.device);
  return (
    <span className="devices-status">
      <span className="devices-state" data-tone={status.tone}>
        <span className="devices-dot" aria-hidden="true" />
        {status.label}
      </span>
      {status.reason === null ? null : (
        <span className="devices-reason">{status.reason}</span>
      )}
    </span>
  );
}

function subtitle(device: DeviceView, words: DevicesWords): string {
  return device.kind === "kitchen_device"
    ? words.drawer.subtitle(
        hardwareLabel(device),
        stationLabel(device.stationId),
      )
    : kindLabel(device.kind);
}

function stationOf(device: DeviceView): DeviceStationId | null {
  return device.kind === "kitchen_device" ? device.stationId : null;
}

/** Sends a command, and on success tells the page what changed. */
async function run(
  tools: DeviceTools,
  command: DeviceCommandName,
  body: Readonly<Record<string, unknown>>,
  message: string,
): Promise<boolean> {
  const saved = await tools.send(command, body);
  if (saved) tools.changed(message);
  return saved;
}

/**
 * A confirm in place for a person with the role. For a person without it,
 * the same button names the role that the action needs.
 */
function GatedConfirm(
  props: ConfirmInPlaceProps &
    Readonly<{ tools: DeviceTools; action: RoleAction; need: NeededRole }>,
): React.ReactNode {
  const { tools, action, need, ...confirm } = props;
  if (tools.allowed(need)) return <ConfirmInPlace {...confirm} />;
  return (
    <Button
      variant={confirm.variant ?? "danger"}
      disabled={confirm.busy}
      onClick={tools.gate(action, need, () => undefined)}
    >
      {confirm.label}
    </Button>
  );
}

/**
 * The one action that the state of a kitchen device asks for: check an
 * unknown task result, confirm a new device, resume after a pause, or
 * request a pause. A person can pause a device with an unknown result too.
 */
function MainAction(
  props: Readonly<{ tools: DeviceTools; device: KitchenDeviceView }>,
): React.ReactNode {
  const { tools, device } = props;
  if (device.enrollment === "pending")
    return <ConfirmDeviceForm tools={tools} device={device} />;
  const { settle, resume } = tools.words.drawer;
  const unknown = device.work.state === "result_unknown";
  const actions: React.ReactNode[] = [];
  if (unknown)
    actions.push(
      <GatedConfirm
        key="settle"
        tools={tools}
        action="settleTask"
        need="operator"
        variant="primary"
        label={settle.label}
        question={settle.question(device.name)}
        consequence={settle.consequence}
        confirmLabel={settle.confirm}
        busy={tools.busy}
        onConfirm={() => {
          void run(tools, "settle", {}, settle.done);
        }}
      />,
    );
  if (device.enrollment !== "revoked" && device.paused)
    actions.push(
      <GatedConfirm
        key="resume"
        tools={tools}
        action="resumeDevice"
        need="operator"
        variant={unknown ? "secondary" : "primary"}
        label={resume.label}
        question={resume.question(device.name)}
        consequence={resume.consequence}
        confirmLabel={resume.confirm}
        busy={tools.busy}
        onConfirm={() => {
          void run(tools, "resume", {}, resume.done(device.name));
        }}
      />,
    );
  // A device with no capability takes no task, so a pause stops nothing.
  else if (device.enrollment !== "revoked" && device.capabilities.length > 0)
    actions.push(
      <Button
        key="pause"
        variant={
          unknown || device.work.state === "idle" ? "secondary" : "primary"
        }
        disabled={tools.busy}
        onClick={tools.gate("requestPause", "operator", () => {
          void run(tools, "pause", {}, tools.words.drawer.pauseRequested);
        })}
      >
        {tools.words.drawer.pause}
      </Button>,
    );
  if (actions.length === 0) return null;
  return <div className="devices-actions">{actions}</div>;
}

function StationField(
  props: Readonly<{
    value: DeviceStationId | null;
    change: (stationId: DeviceStationId) => void;
  }>,
): React.ReactNode {
  const { drawer } = useMessages(DEVICES_MESSAGES);
  const items = stationItems();
  return (
    <label className="devices-field">
      {drawer.station}
      <Select.Root
        items={items}
        value={props.value}
        onValueChange={(stationId) => {
          if (stationId !== null) props.change(stationId);
        }}
      >
        <Select.Trigger>
          <Select.Value placeholder={drawer.chooseStation} />
        </Select.Trigger>
        <Select.Popup>
          {items.map((station) => (
            <Select.Item key={station.value} value={station.value}>
              {station.label}
            </Select.Item>
          ))}
        </Select.Popup>
      </Select.Root>
      <span className="devices-field-hint">{drawer.stationHint}</span>
    </label>
  );
}

function NameField(
  props: Readonly<{ value: string; change: (name: string) => void }>,
): React.ReactNode {
  const { drawer } = useMessages(DEVICES_MESSAGES);
  return (
    <label className="devices-field">
      {drawer.name}
      <input
        required
        maxLength={120}
        value={props.value}
        onChange={(event) => props.change(event.target.value)}
      />
    </label>
  );
}

/** A new device: check its serial number, then name it and give a station. */
function ConfirmDeviceForm(
  props: Readonly<{ tools: DeviceTools; device: KitchenDeviceView }>,
): React.ReactNode {
  const { tools, device } = props;
  const { drawer } = tools.words;
  const [name, setName] = React.useState(device.name);
  const [stationId, setStationId] = React.useState<DeviceStationId>(
    DEVICE_STATIONS[0].stationId,
  );
  return (
    <form
      className="devices-panel"
      onSubmit={(event) => {
        event.preventDefault();
        tools.gate("confirmDevice", "admin", () => {
          void run(
            tools,
            "confirm",
            { name: name.trim(), stationId },
            drawer.active(name.trim()),
          );
        })();
      }}
    >
      <p>
        {reportsOnly(device)
          ? drawer.checkSensor(device.serial)
          : drawer.checkSerial(device.serial)}
      </p>
      <NameField value={name} change={setName} />
      <StationField value={stationId} change={setStationId} />
      <div className="devices-panel-actions">
        <Button variant="primary" type="submit" disabled={tools.busy}>
          {drawer.confirmDevice}
        </Button>
      </div>
    </form>
  );
}

/** The name, and the station of a kitchen device, saved with one press. */
function EditForm(props: Readonly<{ tools: DeviceTools }>): React.ReactNode {
  const { tools } = props;
  const { device } = tools;
  const { drawer } = tools.words;
  const kitchen = device.kind === "kitchen_device";
  const station = stationOf(device);
  const [name, setName] = React.useState(device.name);
  const [stationId, setStationId] = React.useState(station);
  const renamed = name.trim() !== "" && name.trim() !== device.name;
  const moved = stationId !== null && stationId !== station;
  const save = async (): Promise<void> => {
    if (renamed && !(await tools.send("rename", { name: name.trim() }))) return;
    if (moved && !(await tools.send("move", { stationId }))) return;
    tools.changed(
      moved
        ? drawer.movedTo(name.trim(), stationLabel(stationId))
        : drawer.nameSaved,
    );
  };
  return (
    <form
      className="devices-section"
      onSubmit={(event) => {
        event.preventDefault();
        const action: RoleAction = moved
          ? "moveDevice"
          : kitchen
            ? "renameDevice"
            : "renameGateway";
        tools.gate(action, moved ? "admin" : "operator", () => {
          void save();
        })();
      }}
    >
      {kitchen ? <h3>{drawer.nameAndStation}</h3> : null}
      <NameField value={name} change={setName} />
      {kitchen ? (
        <StationField value={stationId} change={setStationId} />
      ) : null}
      <div className="devices-panel-actions">
        <Button
          variant="secondary"
          type="submit"
          disabled={tools.busy || !(renamed || moved)}
        >
          {tools.words.save}
        </Button>
      </div>
    </form>
  );
}

/** Restrict or lift, and revoke: the actions that change access. */
function AccessSection(
  props: Readonly<{ tools: DeviceTools }>,
): React.ReactNode {
  const { tools } = props;
  const { device, words } = tools;
  const { access, revoke: revoking, restrict } = words.drawer;
  const [reason, setReason] = React.useState<string | null>(null);
  const kitchen = device.kind === "kitchen_device" ? device : null;
  const revoke = (
    <GatedConfirm
      tools={tools}
      action={kitchen === null ? "revokeGateway" : "revokeDevice"}
      need="admin"
      label={revoking.label}
      question={revoking.question(device.name)}
      consequence={
        kitchen === null
          ? revoking.gateway
          : reportsOnly(kitchen)
            ? revoking.sensor
            : revoking.device
      }
      confirmLabel={revoking.confirm}
      busy={tools.busy}
      onConfirm={() => {
        void run(tools, "revoke", {}, revoking.done(device.name));
      }}
    />
  );
  if (reason !== null && kitchen !== null)
    return (
      <section className="devices-section">
        <h3>{access}</h3>
        <form
          className="devices-panel"
          onSubmit={(event) => {
            event.preventDefault();
            void run(
              tools,
              "restrict",
              { reason: reason.trim() },
              restrict.done(device.name),
            ).then((saved) => {
              if (saved) setReason(null);
            });
          }}
        >
          <p>
            <strong>{restrict.question(device.name)}</strong>{" "}
            {restrict.consequence}
          </p>
          <label className="devices-field">
            {restrict.reason}
            <input
              autoFocus
              required
              maxLength={200}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            />
          </label>
          <div className="devices-panel-actions">
            <Button variant="primary" type="submit" disabled={tools.busy}>
              {restrict.confirm}
            </Button>
            <Button variant="secondary" onClick={() => setReason(null)}>
              {words.cancel}
            </Button>
          </div>
        </form>
      </section>
    );
  return (
    <section className="devices-section">
      <h3>{access}</h3>
      <div className="devices-actions">
        {kitchen === null ? null : kitchen.enrollment === "restricted" ? (
          <Button
            variant="secondary"
            disabled={tools.busy}
            onClick={tools.gate("liftRestriction", "admin", () => {
              void run(tools, "lift", {}, words.drawer.lifted);
            })}
          >
            {words.drawer.lift}
          </Button>
        ) : kitchen.enrollment === "active" ? (
          <Button
            variant="secondary"
            disabled={tools.busy}
            onClick={tools.gate("restrictDevice", "operator", () =>
              setReason(""),
            )}
          >
            {restrict.label}
          </Button>
        ) : null}
        {revoke}
      </div>
    </section>
  );
}

function CameraSnapshots(
  props: Readonly<{
    deviceId: string;
    organisationId: string;
    enabled: boolean;
    tools: DeviceTools;
    askRole: (action: RoleAction, need: NeededRole) => void;
  }>,
): React.ReactNode {
  const { deviceId, organisationId, enabled, tools, askRole } = props;
  const { snapshots: text } = tools.words;
  const mayAsk = tools.allowed("operator");
  const [busy, setBusy] = React.useState(false);
  const [note, setNote] = React.useState("");
  const [read, setRead] = React.useState<SnapshotRead | null>(null);
  React.useEffect(() => {
    if (!enabled || !mayAsk) return undefined;
    let current = true;
    void readDeviceSnapshots(organisationId, deviceId).then((next) => {
      if (current) setRead(next);
    });
    return () => {
      current = false;
    };
  }, [enabled, mayAsk, organisationId, deviceId]);
  const setEnabled = async (next: boolean): Promise<void> => {
    setBusy(true);
    const saved = await writeSnapshotsEnabled(organisationId, next);
    setBusy(false);
    if (!saved) {
      setNote(text.saveFailed);
      return;
    }
    setNote("");
    tools.changed(next ? text.on : text.off);
  };
  const take = async (): Promise<void> => {
    setBusy(true);
    setNote("");
    const answer = await takeDeviceSnapshot(organisationId, deviceId);
    if (answer === "no_access") {
      setBusy(false);
      askRole("seeSnapshots", "admin");
      return;
    }
    if (answer === "failed") {
      setBusy(false);
      setNote(text.cameraFailed);
      return;
    }
    setNote(text.willSend);
    const count = read?.kind === "read" ? read.snapshots.length : 0;
    for (let attempt = 0; attempt < 8; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 1_000));
      const next = await readDeviceSnapshots(organisationId, deviceId);
      setRead(next);
      if (next.kind === "read" && next.snapshots.length > count) {
        setNote("");
        break;
      }
    }
    setBusy(false);
  };
  const status = note === "" ? null : <p role="status">{note}</p>;
  if (!enabled)
    return (
      <section className="devices-section">
        <h3>{text.title}</h3>
        <p>{text.offLead}</p>
        <GatedConfirm
          tools={tools}
          action="turnOnSnapshots"
          need="admin"
          variant="secondary"
          label={text.turnOnLabel}
          question={text.turnOnQuestion}
          consequence={text.turnOnConsequence}
          confirmLabel={text.turnOn}
          busy={busy}
          onConfirm={() => setEnabled(true)}
        />
        {status}
      </section>
    );
  if (!mayAsk || read?.kind === "no_access")
    return (
      <section className="devices-section">
        <h3>{text.title}</h3>
        <Button variant="link" onClick={() => askRole("seeSnapshots", "admin")}>
          {text.askAccess}
        </Button>
      </section>
    );
  const snapshots = read?.kind === "read" ? read.snapshots : [];
  return (
    <section className="devices-section">
      <h3>{text.title}</h3>
      <p>{text.retention}</p>
      <div className="devices-actions">
        <Button
          variant="secondary"
          disabled={busy}
          onClick={() => {
            void take();
          }}
        >
          {text.take}
        </Button>
        <Button
          variant="link"
          disabled={busy}
          onClick={tools.gate("turnOffSnapshots", "admin", () => {
            void setEnabled(false);
          })}
        >
          {text.turnOff}
        </Button>
      </div>
      {status}
      {read?.kind === "failed" ? <p role="alert">{text.readFailed}</p> : null}
      {snapshots.length === 0 ? null : (
        <ul className="devices-snapshots">
          {snapshots.map((snapshot) => (
            <li key={snapshot.snapshotId}>
              <img
                src={snapshotImagePath(organisationId, snapshot.snapshotId)}
                alt={text.alt(dateTime(snapshot.takenAt))}
                loading="lazy"
              />
              <span className="devices-time">{dateTime(snapshot.takenAt)}</span>
              <span>
                {snapshot.reason === "fault"
                  ? text.faultAsked
                  : text.personAsked}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

type Sample = DeviceActivity["samples"][number];

type Measure = Readonly<{
  name: string;
  unit: string;
  latest: Sample;
  /** In the order of time. */
  points: readonly Sample[];
}>;

/** The samples of each name, as one line. The samples come newest first. */
function measuresOf(samples: readonly Sample[]): readonly Measure[] {
  const byName = new Map<string, Sample[]>();
  for (const sample of samples)
    byName.set(sample.name, [sample, ...(byName.get(sample.name) ?? [])]);
  return [...byName].flatMap(([name, points]) => {
    const latest = points[points.length - 1];
    return latest === undefined
      ? []
      : [{ name, unit: latest.unit, latest, points }];
  });
}

type ActivityRead =
  | Readonly<{ kind: "loading" }>
  | Readonly<{ kind: "failed" }>
  | Readonly<{ kind: "ready"; value: DeviceActivity }>;

/** The activity of a device that the person may read; `null` reads nothing. */
function useActivity(
  organisationId: string,
  device: DeviceView | null,
): ActivityRead {
  const subjectId = device?.deviceId ?? null;
  const readActivity = React.useCallback(
    (signal: AbortSignal) =>
      subjectId === null
        ? Promise.resolve(null)
        : readDeviceActivity(organisationId, subjectId, signal),
    [organisationId, subjectId],
  );
  // The activity can change when the device does, so it reads again then.
  const { read } = useLatestRead(readActivity, {
    reloadOn: JSON.stringify(device),
  });
  if (read.kind === "failed" || (read.kind === "ready" && read.stale))
    return { kind: "failed" };
  return read.kind === "ready" && read.value !== null
    ? { kind: "ready", value: read.value }
    : { kind: "loading" };
}

/** Each measure of the device as a chart, with the device's faults on it. */
function Readings(
  props: Readonly<{ activity: DeviceActivity }>,
): React.ReactNode {
  const { activity } = props;
  const { history } = useMessages(DEVICES_MESSAGES);
  // The events come newest first, and a chart names its newest mark.
  const faults = activity.events
    .filter((event) => event.kind === "health_fault")
    .map((event) => ({
      at: event.createdAt,
      label: history.faultAt(clockTime(event.createdAt)),
    }))
    .reverse();
  return measuresOf(activity.samples).map((measure) => (
    <section key={measure.name} className="devices-section">
      <h3>{sampleName(measure.name)}</h3>
      <p>
        {history.readingAt(
          readingText(measure.latest.value, measure.unit),
          clockTime(measure.latest.at),
        )}
      </p>
      <TrendChart
        height={150}
        points={measure.points}
        marks={faults}
        formatValue={(value) => readingText(value, measure.unit)}
        formatTime={clockTime}
        label={history.chartLabel(
          sampleName(measure.name),
          clockTime(measure.points[0]?.at ?? measure.latest.at),
          clockTime(measure.latest.at),
        )}
      />
    </section>
  ));
}

function ActivityList(
  props: Readonly<{ activity: ActivityRead }>,
): React.ReactNode {
  const { activity } = props;
  const words = useMessages(DEVICES_MESSAGES);
  const language = useLanguage();
  if (activity.kind === "loading") return null;
  return (
    <section className="devices-section">
      <h3>{words.drawer.activity}</h3>
      {activity.kind === "failed" ? (
        <p>{words.activity.readFailed}</p>
      ) : activity.value.events.length === 0 ? (
        <p>{words.activity.nothing}</p>
      ) : (
        <ul>
          {activity.value.events.map((event) => (
            <li key={event.eventId}>
              <span className="devices-time">{dateTime(event.createdAt)}</span>
              <span>{DEVICE_TEXTS.in(language, event.text)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function ManageLink(
  props: Readonly<{
    device: DeviceView;
    pagePaths: DevicePagePaths;
    words: DevicesWords;
    language: Language;
  }>,
): React.ReactNode {
  const { device, pagePaths, language } = props;
  const { manage } = props.words;
  switch (device.kind) {
    case "menu_screen":
      return (
        <Link className="devices-manage" to={pagePaths.menus}>
          {manage.manageIn(workspacePageText("menus", language).title)}
        </Link>
      );
    case "payment_terminal":
      return (
        <Link className="devices-manage" to={pagePaths.terminals}>
          {manage.manageIn(workspacePageText("terminals", language).title)}
        </Link>
      );
    case "shop_mac":
      return (
        <p className="devices-manage-note">
          {manage.macBefore}
          <Link to={pagePaths.chat}>
            {workspacePageText("chat", language).title}
          </Link>
          {manage.macAfter}
        </p>
      );
    default:
      return null;
  }
}

type Fact = Readonly<{ term: string; value: string }>;

function deviceFacts(device: DeviceView, words: DevicesWords): readonly Fact[] {
  const { facts, notReported } = words;
  const heard = { term: facts.lastHeard, value: lastHeard(device) };
  switch (device.kind) {
    case "menu_screen":
      return [heard, { term: facts.paired, value: dateTime(device.pairedAt) }];
    case "shop_mac":
      return [
        heard,
        {
          term: facts.enrollment,
          value:
            device.enrollment === "pending"
              ? formatLifecycle("pending")
              : facts.enrolled,
        },
        {
          term: facts.serviceVersion,
          value: device.serviceVersion ?? notReported,
        },
        { term: facts.speechModel, value: modelLabel(device.modelState) },
        {
          term: facts.speechEngine,
          value:
            device.engine === null
              ? notReported
              : VOICE_ENGINES[device.engine].label,
        },
        ...(device.network === null
          ? []
          : [
              { term: facts.hostname, value: device.network.hostname },
              {
                term: facts.privateAddress,
                value: device.network.privateAddress ?? notReported,
              },
            ]),
      ];
    case "payment_terminal":
      return [
        heard,
        {
          term: facts.squareConnection,
          value: credentialLabel(device.credentialHealth),
        },
        {
          term: facts.device,
          value: device.simulated ? facts.simulated : "Square Terminal",
        },
      ];
    case "gateway":
      return [
        heard,
        { term: facts.enrollment, value: enrollmentLabel(device.enrollment) },
        { term: words.location, value: device.locationId },
        {
          term: facts.version,
          value: device.serviceVersion ?? notReported,
        },
      ];
    case "kitchen_device":
      return kitchenFacts(device, heard, words);
    default:
      return assertNever(device, "Unexpected device");
  }
}

function kitchenFacts(
  device: KitchenDeviceView,
  heard: Fact,
  words: DevicesWords,
): readonly Fact[] {
  const { facts } = words;
  return [
    { term: facts.enrollment, value: enrollmentLabel(device.enrollment) },
    {
      term: facts.connection,
      value: words.connection[device.connection.state],
    },
    {
      term: facts.health,
      value:
        device.health === "not_reported"
          ? words.notReported
          : words.health[device.health],
    },
    heard,
    { term: facts.model, value: device.model },
    { term: kindLabel("gateway"), value: device.gatewayName },
    ...(device.serial === null
      ? []
      : [{ term: facts.serial, value: device.serial }]),
    ...(device.firmwareVersion === null
      ? []
      : [{ term: facts.firmware, value: device.firmwareVersion }]),
    ...(device.capabilities.length === 0
      ? []
      : [
          {
            term: facts.capabilities,
            value: facts.capabilityList(
              device.capabilities
                .map((capability) => capability.label)
                .join(", "),
              device.revision,
            ),
          },
        ]),
    ...(device.faultText === null
      ? []
      : [{ term: facts.deviceSaid, value: facts.quoted(device.faultText) }]),
  ];
}
