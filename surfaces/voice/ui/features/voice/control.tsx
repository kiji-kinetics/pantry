import {
  CLOUD_VOICE_ENGINE,
  DEFAULT_MAC_VOICE_ENGINE,
  parseVoiceMacEnrollmentStart,
  parseVoiceMacList,
  VOICE_ENGINES,
  VOICE_MAC_HEARTBEAT_FRESH_MS,
  VOICE_MAC_LANGUAGE_VERSION,
  voiceMacLanguageLimit,
  type ChatTranscriptionPath,
  type VoiceEngineId,
  type VoiceMacEnrollmentStart,
  type VoiceMacLanguageLimit,
  type VoiceMacView,
} from "@kiji-kinetics/control-api";
import {
  ArrowLeft,
  AudioLines,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  HardDriveDownload,
  Laptop,
  Mic,
  MicOff,
  Trash2,
  X,
} from "lucide-react";
import React from "react";
import {
  LANGUAGE_NAMES,
  LANGUAGES,
  type Language,
} from "@kiji-kinetics/std/language";
import type { Variant } from "@kiji-kinetics/type-utils";
import { createPortal } from "react-dom";

import {
  cancelDialog,
  DialogHeading,
  syncDialog,
} from "@kiji-kinetics/ui/dialog";
import {
  ActionMenu,
  PermissionRequestDialog,
  PantryMark,
  Select,
  type PermissionRequestDecision,
} from "@kiji-kinetics/ui/index";
import type { AccessRouteTransport } from "@kiji-kinetics/control-api/portal/access-models";
import {
  enableCapabilities,
  mayEnableEvery,
  type RequestedCapability,
} from "@kiji-kinetics/area-organisation-contract/ui/features/access/permission-enable";
import {
  ControlApiError,
  controlRead,
  controlWrite,
  readCookie,
} from "@kiji-kinetics/control/portal/control-client";
import { useLanguage, useMessages } from "@kiji-kinetics/ui/language";
import { portalLocale } from "@kiji-kinetics/ui/language-state";
import { workspacePageText } from "@kiji-kinetics/ui/page-names";
import { voiceCountsToday, voiceHeardLastDays } from "./counts";
import { WAKE_PHRASE } from "./wake-phrase";
import { VoiceWave, voiceWaveState } from "./wave";
import {
  chosenMicrophone,
  voiceControlIsOn,
  voiceIsListening,
  voiceTalkKey,
  type VoiceSession,
  type VoiceStatus,
} from "./session";
import { BENCH_COMMAND_EXAMPLES, BENCH_UNDO_WORD } from "./bench-command";
import {
  VOICE_MESSAGES,
  voiceMessages,
  type VoiceMessages,
} from "./voice-messages";
import "./styles.css";

/** The enable request words its refusal in English, so its label stays English. */
const VOICE_CAPABILITY: RequestedCapability = {
  capabilityId: "voice.transcription",
  capabilityVersion: 1,
  label: VOICE_MESSAGES.en.capability,
};

type Props = Readonly<{
  session: VoiceSession;
  organisationId: string;
  workspaceName: string;
  signedInAs: string | null;
  accessPath: string;
  access: Pick<AccessRouteTransport, "read" | "mutate">;
}>;

function useVoiceStatus(session: VoiceSession): VoiceStatus {
  return React.useSyncExternalStore(session.subscribe, session.status);
}

/** The language of the commands that this device takes. */
function useVoiceLanguage(session: VoiceSession): Language {
  return React.useSyncExternalStore(session.subscribe, session.voiceLanguage);
}

/**
 * Why the shop Mac takes no command in the device's language, or null when
 * nothing stops it. The Mac's last check on this device decides. With no check,
 * as on a device that is off or that chose the cloud, the manager's list
 * decides, and a member with no list learns it at the first check.
 */
function useMacLanguageLimit(
  session: VoiceSession,
  macs: readonly VoiceMacView[] | null,
): VoiceMacLanguageLimit | null {
  const language = useVoiceLanguage(session);
  const checked = React.useSyncExternalStore(
    session.subscribe,
    session.macLanguageLimit,
  );
  if (checked !== undefined) return checked;
  const mac = macs === null ? null : answeringMac(macs);
  // A Mac that has not reported its version yet is not known to be old.
  return mac === null || mac.serviceVersion === null
    ? null
    : voiceMacLanguageLimit(
        { serviceVersion: mac.serviceVersion, engine: mac.engine },
        language,
      );
}

function statusText(
  status: VoiceStatus,
  messages: VoiceMessages,
): string | null {
  switch (status.kind) {
    case "off":
      return null;
    case "starting":
      return messages.starting;
    // The microphone button carries the hint, so the composer stays one line.
    case "listening":
      return null;
    case "capturing":
      return status.hold ? messages.listeningHold : messages.listening;
    case "transcribing":
      return messages.transcribing;
    case "needs_tap":
      return null;
    // A stopped state is the crossed microphone: its label gives the reason.
    case "blocked":
      return null;
  }
}

/** Why voice control does not listen, as the label of the microphone button. */
function blockedReason(
  status: Variant<VoiceStatus, "blocked">,
  messages: VoiceMessages,
): string {
  switch (status.reason) {
    case "other_tab":
      return messages.otherTab;
    case "microphone":
      return messages.allowMicrophone;
    case "voice_disabled":
      return messages.offForWorkspace;
    case "failed":
      return messages.failed;
  }
}

/** The name of the talk key in the Portal's language, or null without a keyboard. */
function talkKeyName(messages: VoiceMessages): string | null {
  const key = voiceTalkKey();
  return key === null ? null : messages.talkKey[key];
}

/** How to give a command, as the label of the microphone button. */
function toggleLabel(status: VoiceStatus, messages: VoiceMessages): string {
  if (status.kind === "blocked") return blockedReason(status, messages);
  if (status.kind !== "listening") return messages.voiceControl;
  return messages.onSay(WAKE_PHRASE, talkKeyName(messages));
}

function usesCloud(status: VoiceStatus): boolean {
  return (
    (status.kind === "listening" ||
      status.kind === "capturing" ||
      status.kind === "transcribing") &&
    status.path === "workers_ai"
  );
}

/** The page header's mark: the microphone is open. */
export function VoiceHeaderMark(
  props: Readonly<{ session: VoiceSession }>,
): React.ReactNode {
  const status = useVoiceStatus(props.session);
  const messages = useMessages(VOICE_MESSAGES);
  return voiceIsListening(status) ? (
    <span
      className="voice-header-mark"
      role="img"
      aria-label={messages.headerListening}
    >
      <Mic aria-hidden="true" size={15} />
    </span>
  ) : null;
}

/** The microphone mark on a spoken message in the timeline. */
export function VoiceMessageMark(
  props: Readonly<{
    spoken: Readonly<{
      path: ChatTranscriptionPath;
      engine: VoiceEngineId | null;
    }>;
  }>,
): React.ReactNode {
  const { path, engine } = props.spoken;
  const messages = useMessages(VOICE_MESSAGES);
  // A message from before Plan 82C names no engine.
  const label = messages.spokenCommand(
    path === "shop_mac",
    engine === null ? null : VOICE_ENGINES[engine].label,
  );
  return (
    <span
      className="voice-message-mark"
      role="img"
      aria-label={label}
      title={label}
    >
      <Mic aria-hidden="true" size={13} />
    </span>
  );
}

/** The chat panel's control: the microphone button, its state and the voice dialog. */
export function VoiceControl(props: Props): React.ReactNode {
  const { session } = props;
  const status = useVoiceStatus(session);
  const macLimit = useMacLanguageLimit(session, null);
  const messages = useMessages(VOICE_MESSAGES);
  const [open, setOpen] = React.useState(false);
  const [askAccess, setAskAccess] = React.useState(false);
  // Only a person's own start asks. A reload or a chat that opens shows the state.
  const refusedAfterAsk =
    status.kind === "blocked" &&
    status.reason === "voice_disabled" &&
    status.asked;

  React.useEffect(() => {
    void session.resume();
  }, [session]);
  React.useEffect(() => {
    if (refusedAfterAsk) setAskAccess(true);
  }, [refusedAfterAsk]);

  const text = statusText(status, messages);
  const wave = voiceWaveState(status);
  return (
    <>
      {status.kind === "needs_tap" ? (
        <button
          type="button"
          className="voice-tap"
          onClick={() => void session.tap()}
        >
          {messages.tapToStart}
        </button>
      ) : null}
      {text === null && !usesCloud(status) ? null : (
        <div
          className="voice-status"
          data-state={status.kind}
          aria-live="polite"
        >
          {text}
          {usesCloud(status) ? (
            <span
              className="voice-cloud"
              title={
                session.hostChoice === "workers_ai"
                  ? messages.cloudChosen
                  : macLimit !== null
                    ? messages.cloudMacEnglishOnly
                    : messages.cloudFallback
              }
            >
              {messages.cloud}
            </span>
          ) : null}
        </div>
      )}
      <button
        type="button"
        className="voice-toggle"
        data-state={status.kind}
        aria-label={toggleLabel(status, messages)}
        aria-haspopup="dialog"
        title={toggleLabel(status, messages)}
        onClick={() => setOpen(true)}
      >
        {wave !== null ? (
          <VoiceWave state={wave} level={session.level} />
        ) : status.kind === "blocked" ? (
          <MicOff aria-hidden="true" size={17} />
        ) : (
          <Mic aria-hidden="true" size={17} />
        )}
      </button>
      {/* The composer is a form, and its rules and submit reach all inside it. */}
      {createPortal(
        <div onSubmit={stopSubmit}>
          <VoiceDialog
            {...props}
            open={open}
            status={status}
            close={() => setOpen(false)}
          />
          {askAccess ? (
            <VoiceAccessPrompt {...props} close={() => setAskAccess(false)} />
          ) : null}
        </div>,
        document.body,
      )}
    </>
  );
}

type DialogStatus = Readonly<{
  tone: VoiceDot;
  text: string;
}>;

/** What the dialog says about this device. The composer's line says what to do now. */
function dialogStatus(
  status: VoiceStatus,
  messages: VoiceMessages,
): DialogStatus | null {
  switch (status.kind) {
    case "off":
      return null;
    case "starting":
      return { tone: "wait", text: messages.starting };
    case "listening":
    case "capturing":
    case "transcribing":
      return {
        tone: "ready",
        text:
          status.path === "shop_mac" ? messages.onShopMac : messages.onCloud,
      };
    case "needs_tap":
      return { tone: "wait", text: messages.onNeedsTap };
    case "blocked":
      return {
        tone: "problem",
        text:
          status.reason === "failed"
            ? messages.stopped
            : blockedReason(status, messages),
      };
  }
}

/** The voice dialog: the state on this device, the microphone, the host and the switch. */
export function VoiceDialog(
  props: Pick<Props, "session" | "organisationId"> &
    Readonly<{ open: boolean; status: VoiceStatus; close: () => void }>,
): React.ReactNode {
  const { session, status, open, organisationId } = props;
  const messages = useMessages(VOICE_MESSAGES);
  const dialog = React.useRef<HTMLDialogElement>(null);
  const titleId = React.useId();
  const [view, setView] = React.useState<"main" | "shop_mac">("main");
  const [microphones, setMicrophones] = React.useState<
    readonly MediaDeviceInfo[]
  >([]);
  const [microphone, setMicrophone] = React.useState<string | null>(
    chosenMicrophone(),
  );
  const shopMacs = useShopMacs(organisationId, open);
  const [host, setHost] = React.useState(() => session.hostChoice);
  const language = useVoiceLanguage(session);
  const macLimit = useMacLanguageLimit(session, shopMacs.macs);
  // A Mac that does not take the command language gets no command, so the cloud's path is the only one.
  const commandHost = macLimit === null ? host : "workers_ai";
  const on = status.kind !== "off" && voiceControlIsOn(organisationId);
  const talkKey = talkKeyName(messages);
  const close = props.close;

  React.useEffect(() => {
    // The dialog fades out with the view it shows, then opens on the main one.
    syncDialog(dialog, open, () => setView("main"));
    if (!open) return;
    void navigator.mediaDevices
      ?.enumerateDevices()
      .then((devices) =>
        setMicrophones(
          devices.filter((device) => device.kind === "audioinput"),
        ),
      );
  }, [open, status.kind]);
  // The button that opened this view is gone, so focus moves with the view.
  React.useEffect(() => {
    if (!open) return;
    dialog.current?.scrollTo({ top: 0 });
    dialog.current
      ?.querySelector<HTMLElement>("[data-voice-view-focus]")
      ?.focus({ preventScroll: true });
  }, [view]);

  const microphoneLabelId = React.useId();
  const microphoneValueId = React.useId();
  const microphoneOptions = [
    { id: "", label: messages.defaultMicrophone },
    ...microphones
      .filter(
        (device) => device.deviceId !== "" && device.deviceId !== "default",
      )
      .map((device, index) => ({
        id: device.deviceId,
        label:
          device.label === ""
            ? messages.microphoneNumber(index + 1)
            : device.label,
      })),
  ];
  const chooseMicrophone = (id: string) => {
    const value = id === "" ? null : id;
    setMicrophone(value);
    if (on) {
      session.close();
      void session.turnOn(value);
    }
  };
  const turnOn = () => {
    void session.turnOn(microphone);
    close();
  };

  return (
    <dialog
      ref={dialog}
      className="voice-dialog"
      aria-labelledby={titleId}
      onCancel={cancelDialog.bind(null, close)}
    >
      {view === "shop_mac" ? (
        <ShopMacView
          titleId={titleId}
          shopMacs={shopMacs}
          back={() => setView("main")}
          close={close}
        />
      ) : (
        <>
          <DialogHeading
            id={titleId}
            title={messages.voiceControl}
            close={close}
          />
          <VoiceDialogStatus status={status} on={on} />
          <p className="voice-lead">
            {messages.lead(WAKE_PHRASE, talkKey, language)}
          </p>
          <details className="voice-terms-fold">
            <summary>{messages.shortCommandsFold}</summary>
            <p className="voice-short-lead">
              {messages.shortCommandsLead(BENCH_UNDO_WORD[language])}
            </p>
            <ul className="voice-short-commands" lang={language}>
              {BENCH_COMMAND_EXAMPLES[language].map((example) => (
                <li key={example}>
                  <q>{example}</q>
                </li>
              ))}
            </ul>
          </details>
          {on ? (
            <details className="voice-terms-fold">
              <summary>{messages.termsFold}</summary>
              <VoiceTerms host={commandHost} />
            </details>
          ) : (
            <VoiceTerms host={commandHost} />
          )}
          <div className="voice-microphone">
            <span id={microphoneLabelId}>{messages.microphone}</span>
            <ActionMenu
              className="voice-microphone-menu"
              label={messages.microphone}
              trigger={
                <button
                  type="button"
                  className="voice-microphone-trigger"
                  aria-labelledby={`${microphoneLabelId} ${microphoneValueId}`}
                >
                  <span id={microphoneValueId}>
                    {microphoneOptions.find(
                      (option) => option.id === (microphone ?? ""),
                    )?.label ?? messages.defaultMicrophone}
                  </span>
                  <ChevronDown aria-hidden="true" size={16} />
                </button>
              }
              sections={[
                {
                  id: "microphones",
                  items: microphoneOptions.map((option) => ({
                    id: option.id,
                    label: option.label,
                    icon:
                      option.id === (microphone ?? "") ? (
                        <Check />
                      ) : (
                        <span className="voice-microphone-mark" />
                      ),
                    onSelect: () => {
                      chooseMicrophone(option.id);
                    },
                  })),
                },
              ]}
            />
          </div>
          <VoiceChoiceField
            label={messages.commandLanguage}
            items={LANGUAGE_ITEMS}
            value={language}
            choose={(next) => session.chooseLanguage(next)}
          />
          <VoiceHostChoice
            host={commandHost}
            macLimit={macLimit}
            macs={shopMacs.macs}
            choose={(next) => {
              setHost(next);
              session.chooseHost(next);
            }}
          />
          {shopMacs.macs === null ? null : (
            <ShopMacLink
              macs={shopMacs.macs}
              focus={view === "main"}
              open={() => setView("shop_mac")}
            />
          )}
          {on ? <VoiceDayNote /> : null}
          <VoiceWeekNote />
          <div className="voice-dialog-actions">
            {on ? (
              <button
                type="button"
                className="voice-secondary-button"
                onClick={() => void session.turnOff()}
              >
                {messages.turnOff}
              </button>
            ) : (
              <button type="button" className="primary-button" onClick={turnOn}>
                {messages.turnOn}
              </button>
            )}
            {status.kind === "needs_tap" ? (
              <button
                type="button"
                className="primary-button"
                onClick={() => void session.tap()}
              >
                {messages.start}
              </button>
            ) : null}
            {status.kind === "blocked" ? (
              <button type="button" className="primary-button" onClick={turnOn}>
                {messages.tryAgain}
              </button>
            ) : null}
          </div>
        </>
      )}
    </dialog>
  );
}

function VoiceDialogStatus(
  props: Readonly<{ status: VoiceStatus; on: boolean }>,
): React.ReactNode {
  const messages = useMessages(VOICE_MESSAGES);
  const line = props.on ? dialogStatus(props.status, messages) : null;
  return line === null ? null : (
    <p className="voice-dialog-status" data-tone={line.tone} aria-live="polite">
      <span className="voice-dot" data-tone={line.tone} aria-hidden="true" />
      {line.text}
    </p>
  );
}

/** Many phrases almost heard mean that the device misses this person's wake phrase. */
function VoiceDayNote(): React.ReactNode {
  const messages = useMessages(VOICE_MESSAGES);
  const counts = voiceCountsToday();
  if (counts.wakes + counts.nearWakes + counts.holds === 0) return null;
  return (
    <p className="voice-note" data-voice-day-note="">
      {messages.dayNote(counts.wakes, counts.nearWakes, counts.holds)}
    </p>
  );
}

const WEEK_DAYS = 7;

/** What each engine heard on this device, so that a manager can compare engines (Plan 82C Phase 3). */
function VoiceWeekNote(): React.ReactNode {
  const messages = useMessages(VOICE_MESSAGES);
  const heard = voiceHeardLastDays(WEEK_DAYS);
  if (heard.length === 0) return null;
  return (
    <p className="voice-note" data-voice-week-note="">
      {messages.weekNote(
        WEEK_DAYS,
        heard.map((total) => ({
          engine: VOICE_ENGINES[total.engine].label,
          onShopMac: total.path === "shop_mac",
          commands: total.commands,
          noise: total.noise,
        })),
      )}
    </p>
  );
}

function hostItems(messages: VoiceMessages): readonly Readonly<{
  value: ChatTranscriptionPath;
  label: string;
}>[] {
  return [
    { value: "shop_mac", label: messages.shopMac },
    { value: "workers_ai", label: messages.cloud },
  ];
}

/** The Mac that a grant names: the one that answers, else the first that is not revoked. */
function answeringMac(macs: readonly VoiceMacView[]): VoiceMacView | null {
  const active = macs.filter((mac) => mac.state === "enrolled");
  return (
    active.find((mac) => macStatus(mac).tone === "ready") ?? active[0] ?? null
  );
}

/** Each language in its own script, so that a person finds their own. */
const LANGUAGE_ITEMS = LANGUAGES.map((language) => ({
  value: language,
  label: LANGUAGE_NAMES[language],
}));

/** A choice for this device: a label, a full-width dropdown and a note, as the microphone has. */
function VoiceChoiceField<Value extends string>(
  props: Readonly<{
    label: string;
    items: readonly Readonly<{ value: Value; label: string }>[];
    value: Value;
    choose: (value: Value) => void;
    disabled?: boolean;
    children?: React.ReactNode;
  }>,
): React.ReactNode {
  const { label, items, value, choose } = props;
  return (
    <div className="voice-field">
      <span aria-hidden="true">{label}</span>
      <Select.Root
        items={items}
        value={value}
        disabled={props.disabled === true}
        onValueChange={(next) => {
          if (next !== null && next !== value) choose(next);
        }}
      >
        <Select.Trigger className="voice-field-trigger" aria-label={label}>
          <Select.Value />
        </Select.Trigger>
        <Select.ItemsPopup items={items} />
      </Select.Root>
      {props.children}
    </div>
  );
}

/**
 * Where this device sends a command (VOX-01). The shop Mac runs the engine that a
 * manager chose for it, and the cloud runs Whisper on Workers AI. The choice is
 * for this device only, as the microphone is. When the shop Mac does not take
 * the device's command language, the device has no choice: the field shows the
 * cloud and says why.
 */
function VoiceHostChoice(
  props: Readonly<{
    host: ChatTranscriptionPath;
    macLimit: VoiceMacLanguageLimit | null;
    macs: readonly VoiceMacView[] | null;
    choose: (host: ChatTranscriptionPath) => void;
  }>,
): React.ReactNode {
  const { host, macs, macLimit } = props;
  const messages = useMessages(VOICE_MESSAGES);
  const mac = macs === null ? null : answeringMac(macs);
  const cloudEngine = VOICE_ENGINES[CLOUD_VOICE_ENGINE].label;
  let note: string;
  if (macLimit === "service_version")
    note = messages.hostMacOlder(VOICE_MAC_LANGUAGE_VERSION, cloudEngine);
  else if (macLimit === "engine")
    note = messages.hostMacEngine(
      VOICE_ENGINES[DEFAULT_MAC_VOICE_ENGINE].label,
      cloudEngine,
    );
  else if (host === "workers_ai") note = messages.hostCloud(cloudEngine);
  else if (mac !== null)
    note = messages.hostMac(
      VOICE_ENGINES[mac.engine ?? DEFAULT_MAC_VOICE_ENGINE].label,
      cloudEngine,
    );
  else if (macs !== null && macs.every((one) => one.state === "revoked"))
    note = messages.hostNoMac(cloudEngine);
  else note = messages.hostMacUnknown(cloudEngine);
  return (
    <VoiceChoiceField
      label={messages.transcription}
      items={hostItems(messages)}
      value={host}
      choose={props.choose}
      disabled={macLimit !== null}
    >
      <p className="voice-note" data-voice-host-note="">
        {note}
      </p>
    </VoiceChoiceField>
  );
}

/** The disclosures that a person reads before voice control turns on. */
function VoiceTerms(
  props: Readonly<{ host: ChatTranscriptionPath }>,
): React.ReactNode {
  const messages = useMessages(VOICE_MESSAGES);
  return (
    <ul className="voice-terms">
      <li>
        <Mic aria-hidden="true" size={16} />
        <span>{messages.termMicrophone}</span>
      </li>
      <li>
        <AudioLines aria-hidden="true" size={16} />
        <span>
          {props.host === "workers_ai" ? messages.termCloud : messages.termMac}
        </span>
      </li>
      <li>
        <Trash2 aria-hidden="true" size={16} />
        <span>{messages.termNoAudio}</span>
      </li>
      <li>
        <HardDriveDownload aria-hidden="true" size={16} />
        <span>{messages.termDevice}</span>
      </li>
    </ul>
  );
}

function macsPath(organisationId: string): string {
  return `/v1/control/organisations/${encodeURIComponent(organisationId)}/voice/macs`;
}

/** A Mac request's answer. A lost connection stays a failure. */
async function macRequest(
  path: string,
  method: "GET" | "POST",
  payload?: unknown,
): Promise<Readonly<{ ok: boolean; status: number; body: unknown }>> {
  // Without a session Pantry refuses a change.
  if (method === "POST" && readCookie("pantry_csrf") === null)
    return { ok: false, status: 403, body: null };
  try {
    const body = await (method === "GET"
      ? controlRead(path)
      : controlWrite(path, "POST", payload));
    return { ok: true, status: 200, body };
  } catch (error) {
    if (error instanceof ControlApiError && error.status !== null)
      return { ok: false, status: error.status, body: error.details };
    throw error;
  }
}

/** `--code=` keeps a code that starts with "-" a value, not an option, for the Mac's parser. */
function installCommand(start: VoiceMacEnrollmentStart): string {
  const origin = window.location.origin;
  return `curl -fsSL ${origin}/shop-voice/install.sh | sh -s -- --origin ${origin} --organisation ${start.organisationId} --mac ${start.macId} --code=${start.code} --accept-letsencrypt-terms`;
}

/** A new Mac starts with the default engine (Plan 82C D2). */
const INSTALLED_ENGINE = VOICE_ENGINES[DEFAULT_MAC_VOICE_ENGINE];
/** Kokoro and its voice (`SPEECH_FILES` in `services/shop-voice/shop_voice/model_files.py`). */
const ANSWER_VOICE_BYTES = 92_886_853;

function installDownload(messages: VoiceMessages): string {
  return messages.installDownload(
    INSTALLED_ENGINE.label,
    ((INSTALLED_ENGINE.macDownloadBytes + ANSWER_VOICE_BYTES) / 1e9).toFixed(1),
    INSTALLED_ENGINE.licence,
  );
}

type VoiceDot = "ready" | "wait" | "problem" | "none";
type MacStatus = Readonly<{ tone: VoiceDot; text: string }>;

function macStatus(mac: VoiceMacView): MacStatus {
  const messages = voiceMessages();
  if (mac.state === "pending")
    return { tone: "wait", text: messages.waitingForInstall };
  if (mac.lastHeartbeatAt === null)
    return { tone: "wait", text: messages.installedNoAnswer };
  if (Date.now() - mac.lastHeartbeatAt > VOICE_MAC_HEARTBEAT_FRESH_MS)
    return { tone: "problem", text: messages.noAnswer };
  const engine = VOICE_ENGINES[mac.engine ?? DEFAULT_MAC_VOICE_ENGINE].label;
  if (mac.modelState === "downloading")
    return { tone: "wait", text: messages.downloads(engine) };
  if (mac.modelState === "none" || mac.modelState === null)
    return { tone: "wait", text: messages.waitingFor(engine) };
  // The Mac keeps its engine until it has the files of the chosen one.
  if (macChangesEngine(mac))
    return {
      tone: "ready",
      text: messages.readyChanging(
        engine,
        VOICE_ENGINES[mac.engineChoice].label,
      ),
    };
  return { tone: "ready", text: messages.ready(engine) };
}

function macChangesEngine(mac: VoiceMacView): boolean {
  return mac.engine !== null && mac.engine !== mac.engineChoice;
}

/** The Mac is on its way, so its row changes soon. A heartbeat comes each minute. */
function macIsSettled(mac: VoiceMacView): boolean {
  const { tone } = macStatus(mac);
  return tone === "problem" || (tone === "ready" && !macChangesEngine(mac));
}

function gigabytes(bytes: number): string {
  return `${(bytes / 1e9).toFixed(1)} GB`;
}

const MAC_POLL_SOON_MS = 5_000;
const MAC_POLL_SETTLED_MS = 30_000;

type ShopMacs = Readonly<{
  /** Null while the list has not loaded, and for a member who does not manage. */
  macs: readonly VoiceMacView[] | null;
  /** The command that the manager has now. It goes when the Mac uses its code. */
  install: VoiceMacEnrollmentStart | null;
  error: string | null;
  add: () => Promise<void>;
  revoke: (macId: string) => Promise<void>;
  chooseEngine: (macId: string, engine: VoiceEngineId) => Promise<void>;
}>;

/**
 * The manager's list of Macs, read again while the dialog is open. The state
 * lives with the dialog, so that a closed dialog does not lose the one-time code.
 */
function useShopMacs(organisationId: string, open: boolean): ShopMacs {
  const [listed, setListed] = React.useState<readonly VoiceMacView[] | null>(
    null,
  );
  const [started, setStarted] = React.useState<VoiceMacEnrollmentStart | null>(
    null,
  );
  const [error, setError] = React.useState<string | null>(null);
  const messages = useMessages(VOICE_MESSAGES);
  const latest = React.useRef(0);

  const load = React.useCallback(async () => {
    const request = ++latest.current;
    const response = await macRequest(macsPath(organisationId), "GET");
    // A member who does not manage the workspace gets a refusal: show nothing.
    if (!response.ok) return null;
    const macs = parseVoiceMacList(response.body)?.macs ?? [];
    if (request === latest.current) setListed(macs);
    return macs;
  }, [organisationId]);

  React.useEffect(() => {
    if (!open) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const next = (ms: number) => {
      timer = setTimeout(() => void read(), ms);
    };
    const read = async () => {
      if (document.visibilityState !== "visible") {
        next(MAC_POLL_SOON_MS);
        return;
      }
      try {
        const macs = await load();
        if (stopped || macs === null) return;
        const active = macs.filter((mac) => mac.state !== "revoked");
        next(
          active.every(macIsSettled) ? MAC_POLL_SETTLED_MS : MAC_POLL_SOON_MS,
        );
      } catch {
        if (!stopped) next(MAC_POLL_SETTLED_MS);
      }
    };
    void read();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [load, open]);

  const add = async () => {
    setError(null);
    const response = await macRequest(macsPath(organisationId), "POST");
    const start = response.ok
      ? parseVoiceMacEnrollmentStart(response.body)
      : null;
    if (start === null) {
      setError(
        response.status === 503 ? messages.noNameZone : messages.macNotAdded,
      );
      return;
    }
    setStarted(start);
    await load();
  };
  const revoke = async (macId: string) => {
    setError(null);
    const response = await macRequest(
      `${macsPath(organisationId)}/${macId}/revoke`,
      "POST",
    );
    if (!response.ok) setError(messages.macNotRevoked);
    await load();
  };
  const chooseEngine = async (macId: string, engine: VoiceEngineId) => {
    setError(null);
    const response = await macRequest(
      `${macsPath(organisationId)}/${macId}/engine`,
      "POST",
      { engine },
    );
    if (!response.ok) setError(messages.engineNotChanged);
    await load();
  };

  const install =
    started !== null &&
    started.expiresAt > Date.now() &&
    listed?.some(
      (mac) => mac.macId === started.macId && mac.state === "pending",
    )
      ? started
      : null;
  return { macs: listed, install, error, add, revoke, chooseEngine };
}

/** The dialog's row for a manager. The list and the install are on their own view. */
function ShopMacLink(
  props: Readonly<{
    macs: readonly VoiceMacView[];
    focus: boolean;
    open: () => void;
  }>,
): React.ReactNode {
  const messages = useMessages(VOICE_MESSAGES);
  const active = props.macs.filter((mac) => mac.state !== "revoked");
  const statuses = active.map(macStatus);
  const best =
    statuses.find((status) => status.tone === "ready") ?? statuses[0] ?? null;
  const prefix = active.length > 1 ? messages.macCount(active.length) : "";
  return (
    <button
      type="button"
      className="voice-mac-link"
      data-voice-view-focus={props.focus ? "" : undefined}
      onClick={props.open}
    >
      <span className="voice-mac-link-icon" aria-hidden="true">
        <Laptop size={18} />
      </span>
      <span className="voice-mac-link-copy">
        <span>{messages.shopMac}</span>
        <small>
          {best === null ? null : (
            <span
              className="voice-dot"
              data-tone={best.tone}
              aria-hidden="true"
            />
          )}
          {best === null ? messages.notAdded : `${prefix}${best.text}`}
        </small>
      </span>
      <ChevronRight aria-hidden="true" size={18} />
    </button>
  );
}

/** A manager adds and revokes the shop's Mac here. Other members do not see it. */
function ShopMacView(
  props: Readonly<{
    titleId: string;
    shopMacs: ShopMacs;
    back: () => void;
    close: () => void;
  }>,
): React.ReactNode {
  const { macs, install, error, add, revoke, chooseEngine } = props.shopMacs;
  const messages = useMessages(VOICE_MESSAGES);
  const active = (macs ?? []).filter((mac) => mac.state !== "revoked");
  return (
    <>
      <div className="access35-dialog-heading">
        <div className="voice-view-title">
          <button
            type="button"
            className="icon-button"
            aria-label={messages.backToVoiceControl}
            data-voice-view-focus=""
            onClick={props.back}
          >
            <ArrowLeft aria-hidden="true" size={18} />
          </button>
          <h2 id={props.titleId}>{messages.shopMac}</h2>
        </div>
        <button
          type="button"
          className="icon-button"
          aria-label={messages.closeVoiceControl}
          onClick={props.close}
        >
          <X aria-hidden="true" size={18} />
        </button>
      </div>
      <p className="voice-lead">{messages.shopMacLead}</p>
      {active.length === 0 ? null : (
        <ul className="voice-mac-list">
          {active.map((mac) => (
            <ShopMacRow
              key={mac.macId}
              mac={mac}
              hasCommand={install?.macId === mac.macId}
              revoke={revoke}
              chooseEngine={chooseEngine}
            />
          ))}
        </ul>
      )}
      {install === null ? (
        <button
          type="button"
          className={
            active.length === 0 ? "primary-button" : "voice-secondary-button"
          }
          data-voice-add=""
          onClick={() => void add()}
        >
          {messages.addShopMac}
        </button>
      ) : (
        <InstallSteps start={install} />
      )}
      {error === null ? null : (
        <p className="voice-error" role="alert">
          {error}
        </p>
      )}
      <p className="voice-note">{messages.managersOnly}</p>
    </>
  );
}

function ShopMacRow(
  props: Readonly<{
    mac: VoiceMacView;
    hasCommand: boolean;
    revoke: (macId: string) => Promise<void>;
    chooseEngine: (macId: string, engine: VoiceEngineId) => Promise<void>;
  }>,
): React.ReactNode {
  const { mac, hasCommand, revoke, chooseEngine } = props;
  const [confirming, setConfirming] = React.useState(false);
  const messages = useMessages(VOICE_MESSAGES);
  const status = macStatus(mac);
  const pending = mac.state === "pending";
  return (
    <li className="voice-mac-row">
      <div className="voice-mac-row-main">
        <span className="voice-mac-row-copy">
          <strong>{mac.hostname}</strong>
          <small>
            <span
              className="voice-dot"
              data-tone={status.tone}
              aria-hidden="true"
            />
            {status.text}
          </small>
        </span>
        {confirming ? null : (
          <button
            type="button"
            className="voice-text-button"
            onClick={() =>
              pending ? void revoke(mac.macId) : setConfirming(true)
            }
          >
            {pending ? messages.remove : messages.revoke}
          </button>
        )}
      </div>
      {mac.state === "enrolled" && mac.engines.length > 1 ? (
        <MacEngineChoice mac={mac} chooseEngine={chooseEngine} />
      ) : null}
      {pending && !hasCommand ? (
        <p className="voice-note">{messages.installOnce}</p>
      ) : null}
      {confirming ? (
        <div className="voice-mac-confirm">
          <p>{messages.revokeWarning}</p>
          <div className="voice-dialog-actions">
            <button
              type="button"
              className="voice-secondary-button"
              onClick={() => setConfirming(false)}
            >
              {messages.keepMac}
            </button>
            <button
              type="button"
              className="primary-button"
              onClick={() => void revoke(mac.macId)}
            >
              {messages.revokeMac}
            </button>
          </div>
        </div>
      ) : null}
    </li>
  );
}

/**
 * A manager chooses the Mac's speech engine (Plan 82C D2). The Mac downloads a
 * new engine's files, keeps the old engine until then, and keeps the old files
 * for 14 days, so a change back needs no download.
 */
function MacEngineChoice(
  props: Readonly<{
    mac: VoiceMacView;
    chooseEngine: (macId: string, engine: VoiceEngineId) => Promise<void>;
  }>,
): React.ReactNode {
  const { mac, chooseEngine } = props;
  const messages = useMessages(VOICE_MESSAGES);
  const items = mac.engines.map((engine) => ({
    value: engine,
    label: VOICE_ENGINES[engine].label,
  }));
  const chosen = VOICE_ENGINES[mac.engineChoice];
  const running = VOICE_ENGINES[mac.engine ?? DEFAULT_MAC_VOICE_ENGINE];
  return (
    <div className="voice-mac-engine">
      <span>{messages.speechEngine}</span>
      <Select.Root
        items={items}
        value={mac.engineChoice}
        onValueChange={(engine) => {
          if (engine !== null && engine !== mac.engineChoice)
            void chooseEngine(mac.macId, engine);
        }}
      >
        <Select.Trigger size="sm" aria-label={messages.speechEngine}>
          <Select.Value />
        </Select.Trigger>
        <Select.Popup>
          {items.map((item) => (
            <Select.Item key={item.value} value={item.value}>
              {item.label}
            </Select.Item>
          ))}
        </Select.Popup>
      </Select.Root>
      {macChangesEngine(mac) ? (
        <p className="voice-note">
          {messages.engineChange(
            chosen.label,
            gigabytes(chosen.macDownloadBytes),
            chosen.licence,
            gigabytes(chosen.macMemoryBytes),
            running.label,
          )}
        </p>
      ) : null}
    </div>
  );
}

/** Each flag and its value stay on one line when the command wraps. */
function commandParts(command: string): readonly string[] {
  return command.split(/ (?=--[a-z])/u);
}

function InstallSteps(
  props: Readonly<{ start: VoiceMacEnrollmentStart }>,
): React.ReactNode {
  const command = installCommand(props.start);
  const messages = useMessages(VOICE_MESSAGES);
  const [copy, setCopy] = React.useState<"ready" | "copied" | "failed">(
    "ready",
  );
  const until = new Date(props.start.expiresAt).toLocaleTimeString(
    portalLocale(),
    {
      hour: "numeric",
      minute: "2-digit",
    },
  );
  const copyCommand = () => {
    void navigator.clipboard.writeText(command).then(
      () => setCopy("copied"),
      () => setCopy("failed"),
    );
  };
  return (
    <div className="voice-install">
      <p>{messages.installSteps(until, installDownload(messages))}</p>
      <code>
        {commandParts(command).map((part, index) => (
          <React.Fragment key={part}>
            {index === 0 ? "" : " "}
            <span>{part}</span>
          </React.Fragment>
        ))}
      </code>
      <div className="voice-dialog-actions">
        <button type="button" className="primary-button" onClick={copyCommand}>
          {copy === "copied" ? (
            <Check aria-hidden="true" size={16} />
          ) : (
            <Copy aria-hidden="true" size={16} />
          )}
          <span aria-live="polite">
            {copy === "copied" ? messages.copied : messages.copyCommand}
          </span>
        </button>
      </div>
      {copy === "failed" ? (
        <p className="voice-error" role="alert">
          {messages.copyFailed}
        </p>
      ) : null}
    </div>
  );
}

/** The Organisation's off switch is on: ask for it in place, not on the Access page. */
function VoiceAccessPrompt(
  props: Props & Readonly<{ close: () => void }>,
): React.ReactNode {
  const { access, organisationId, session, close } = props;
  const messages = useMessages(VOICE_MESSAGES);
  const language = useLanguage();
  const [authority, setAuthority] = React.useState<
    "loading" | "grant" | "explain"
  >("loading");
  const [pending, setPending] = React.useState<"allow" | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    let current = true;
    void access.read(organisationId, null, null).then((result) => {
      if (current)
        setAuthority(
          result.ok && mayEnableEvery(result.value, [VOICE_CAPABILITY])
            ? "grant"
            : "explain",
        );
    });
    return () => {
      current = false;
    };
  }, [access, organisationId]);

  const allow = async (): Promise<boolean> => {
    session.unlockSpeech();
    setPending("allow");
    setError(null);
    const failed = await enableCapabilities(
      access,
      organisationId,
      [VOICE_CAPABILITY],
      language,
    );
    setPending(null);
    if (failed !== null) {
      setError(failed);
      return false;
    }
    close();
    await session.turnOn(chosenMicrophone());
    return true;
  };
  const decline = () => {
    close();
    void session.turnOff();
  };
  const decision: PermissionRequestDecision =
    authority === "explain"
      ? {
          kind: "explain",
          message: messages.askManager,
          pending: null,
          error,
          primary: {
            label: messages.checkAgain,
            onSelect: () => {
              close();
              void session.turnOn(chosenMicrophone());
            },
          },
          secondary: { label: messages.close, onSelect: decline },
        }
      : {
          kind: "grant",
          pending: authority === "loading" ? "allow" : pending,
          error,
          onAllow: allow,
          onDeny: decline,
        };
  return (
    <PermissionRequestDialog
      open={true}
      onClose={decline}
      requester={{ name: messages.voiceControl, icon: <PantryMark /> }}
      target={{
        name: props.workspaceName,
        icon: <Mic aria-hidden="true" size={30} strokeWidth={1.5} />,
      }}
      title={messages.accessTitle}
      subtitle={
        authority === "explain"
          ? messages.accessOff
          : messages.accessOffExpected
      }
      listHeading={messages.accessListHeading}
      items={[
        {
          id: VOICE_CAPABILITY.capabilityId,
          label: messages.capability,
          description: messages.capabilityDescription,
          required: true,
        },
      ]}
      selectedIds={[VOICE_CAPABILITY.capabilityId]}
      onSelectionChange={ignoreSelection}
      decision={decision}
      footnote={
        authority === "explain" ? null : (
          <>
            {messages.accessFootnoteBefore}
            <a href={props.accessPath}>
              {workspacePageText("access", language).title}
            </a>
            {messages.accessFootnoteAfter}
          </>
        )
      }
      signedInAs={
        props.signedInAs === null
          ? null
          : { name: props.signedInAs, action: null }
      }
    />
  );
}

function ignoreSelection(): void {}

function stopSubmit(event: React.FormEvent): void {
  event.stopPropagation();
}
