import type {
  DeviceHardwareKind,
  DeviceKind,
  DeviceStationId,
  DeviceView,
  KitchenDeviceView,
} from "@kiji-kinetics/control-api";
import { defineMessages } from "@kiji-kinetics/std/language";
import type { Variant } from "@kiji-kinetics/type-utils";

/*
 * The text of the Devices page (Plan 101): the list, the drawer, the Add
 * gateway dialog, the alert times and the role dialog. A fixed value of the
 * device contract (a kind, a station, a connection state) gets its label here,
 * keyed by the value. Names, models, ids and the text that a device or the
 * server writes stay as they are.
 */

type OtherKind = Exclude<DeviceKind, "kitchen_device">;
type ConnectionState = DeviceView["connection"]["state"];
type Readiness = KitchenDeviceView["readiness"];
type BlockedReason = Variant<Readiness, "blocked">["reason"];
/** `pendingSensor` is `pending` for a device that only reports. */
type AnswerKey =
  Exclude<Readiness["kind"], "blocked"> | BlockedReason | "pendingSensor";
type CredentialProblem = Exclude<
  Variant<DeviceView, "payment_terminal">["credentialHealth"],
  "active"
>;
type SpeechModelState = NonNullable<
  Variant<DeviceView, "shop_mac">["modelState"]
>;

const KINDS_EN = {
  menu_screen: "Menu screen",
  shop_mac: "Shop Mac",
  payment_terminal: "Payment terminal",
  gateway: "Gateway",
  kitchen_device: "Kitchen device",
} satisfies Readonly<Record<DeviceKind, string>>;

const KINDS_JA: typeof KINDS_EN = {
  menu_screen: "メニュー画面",
  shop_mac: "店舗のMac",
  payment_terminal: "決済端末",
  gateway: "ゲートウェイ",
  kitchen_device: "キッチンのデバイス",
};

const SNAPSHOT_RETENTION_EN =
  "Kiji deletes each image after seven days and keeps no video.";
const SNAPSHOT_RETENTION_JA =
  "Kiji は各画像を7日後に削除し、動画は保存しません。";

function devicesEnglish(count: number): string {
  return `${count} ${count === 1 ? "device" : "devices"}`;
}

function unique(values: readonly string[]): readonly string[] {
  return [...new Set(values)];
}

export const DEVICES_MESSAGES = defineMessages({
  en: {
    cancel: "Cancel",
    close: "Close",
    save: "Save",
    tryAgain: "Try again",
    notReported: "Not reported",
    location: "Location",
    addGateway: "Add gateway",
    alertTimes: "Alert times",
    kinds: KINDS_EN,
    groups: {
      gateway: "Gateways",
      menu_screen: "Menu screens",
      shop_mac: "Shop Macs",
      payment_terminal: "Payment terminals",
    } satisfies Readonly<Record<OtherKind, string>>,
    hardware: {
      cobot: "Cobot",
      appliance: "Appliance",
      servo: "Servo",
      relay: "Relay",
      camera: "Camera",
      receipt_printer: "Receipt printer",
      other: "Device",
    } satisfies Readonly<
      Record<Exclude<DeviceHardwareKind, "payment_terminal">, string>
    >,
    stations: {
      station_bakery: "Bakery",
      station_bar: "Bar",
    } satisfies Readonly<Record<DeviceStationId, string>>,
    noStation: "No station yet",
    connection: {
      connected: "Connected",
      quiet: "Quiet",
      offline: "Offline",
      unknown: "Unknown",
      closed: "Closed",
      never_connected: "Never connected",
      managed_by_provider: "Managed by provider",
    } satisfies Readonly<Record<ConnectionState, string>>,
    health: {
      ok: "OK",
      warning: "Warning",
      fault: "Fault",
    } satisfies Readonly<
      Record<Exclude<KitchenDeviceView["health"], "not_reported">, string>
    >,
    /** A reading with the unit `open`: a door. */
    door: { open: "Open", closed: "Closed" },
    status: {
      notConnectedYet: "Not connected yet",
      waitingForInstall: "Waiting for install",
      cannotTakePayments: "Cannot take payments",
      checkSquare: "Check the Square connection",
      managedBySquare: "Managed by Square",
      updateNeeded: "Update needed",
      busy: "Busy",
      restricted: "Restricted",
      paused: "Paused",
      resultUnknown: "Result unknown",
    },
    reasons: {
      savedCopy: "It shows its saved copy",
      openScreenPage: "Open the screen page on the device",
      installNotFinished: "The install command has not finished",
      fallbackVoice: "Voice commands use the fallback service",
      assignmentRetired: "Its assignment is retired",
      simulated: "A simulated terminal for tests",
      accessRemoved: "Its access is removed",
      devicesBehind: (count: number) => `${devicesEnglish(count)} behind it`,
      belowVersion: "Its version is below the supported version",
      noRecentMessage: "It sent no recent message. New work stopped",
      checkPower: "Check its power and network",
      checkGatewayOn: "Check that the gateway is on",
      personRestricted: "A person restricted it",
      faultReported: "The device reports a fault",
      warningReported: "The device reports a warning",
      faultCode: (code: string) => `The device reports fault ${code}`,
      /** A code that Pantry knows, in words; null for another code. */
      knownCode: (code: string): string | null => {
        switch (code) {
          case "ABOVE_LIMIT":
            return "A reading is above its limit";
          case "BELOW_LIMIT":
            return "A reading is below its limit";
          case "DOOR_OPEN":
            return "The door stays open";
          case "OFFLINE":
            return "The sensor is offline";
          case "SILENT":
            return "The sensor sends nothing";
          case "BATTERY_LOW":
            return "The battery is low";
          default:
            return null;
        }
      },
      pauseConfirmed: "New work stopped until a person resumes it",
      pauseUnconfirmed:
        "New work stopped. The gateway has not confirmed the pause yet",
      cannotHear: (gateway: string) => `Cannot hear ${gateway}`,
      doNotRepeat: "Do not repeat the task until a person checks it",
    },
    answers: {
      ready: "This device can take the next task when a physical run names it.",
      not_applicable:
        "This device reports its health. It takes no kitchen tasks.",
      busy: "This device has a task now. It can take the next task when this one ends.",
      pending:
        "The gateway found this device. It takes no work until a person confirms it.",
      pendingSensor:
        "The gateway found this sensor. Kiji Pantry sends no alert for it until a person confirms it.",
      restricted:
        "A person restricted this device. Kiji Pantry sends it no new task until an admin lifts this.",
      revoked: "This device has no access, and Kiji Pantry sends it no task.",
      fault:
        "This device reports a fault, so Kiji Pantry sends it no new task. Check the machine in the shop.",
      paused:
        "Kiji Pantry stopped new work on this device until a person resumes it.",
      connection_lost:
        "Kiji Pantry cannot hear this device, so it sends no new task. The device may still be on.",
      result_unknown:
        "Kiji Pantry does not know if the last task finished. Check the machine, then mark the result as checked.",
    } satisfies Readonly<Record<AnswerKey, string>>,
    credential: {
      degraded: "Square reports a problem",
      reauth_required: "Square needs a new sign-in",
      disabled: "The connection is off",
      revoked: "Square access is removed",
      unavailable: "Kiji Pantry cannot read the connection",
    } satisfies Readonly<Record<CredentialProblem, string>>,
    speechModel: {
      loaded: "Speech model loaded",
      loading: "Speech model loading",
      downloading: "Speech model downloading",
      unloaded: "Speech model not in memory",
      none: "No speech model",
    } satisfies Readonly<Record<SpeechModelState, string>>,
    speechModelNotReported: "Speech model not reported",
    heard: {
      never: "Never",
      notTracked: "Not tracked",
      justNow: "Just now",
      minutesAgo: (minutes: number) => `${minutes} min ago`,
    },
    page: {
      loading: "Loading devices",
      readFailed: "The devices could not be read.",
      alertTimesSaved: "Alert times saved.",
      unreadable: (kinds: readonly DeviceKind[]) =>
        `Pantry could not read ${unique(
          kinds.map((kind) => `${KINDS_EN[kind].toLowerCase()}s`),
        ).join(" and ")}. This list can be incomplete.`,
      stale: (time: string) =>
        `This list could not refresh. It shows the read from ${time}.`,
      emptyTitle: "No devices yet",
      emptyDescription:
        "Add a gateway for kitchen devices. A menu screen or a payment terminal shows here after you pair it.",
      openPage: (page: string) => `Open ${page}`,
      /** The count of devices. The bar below it has the count of each state. */
      count: (total: number) => devicesEnglish(total),
      /** The name of the bar of states, for a screen reader. */
      statesLabel: (total: number) => `The states of the ${total} devices`,
      filterByAttention: "Filter by attention",
      all: "All",
      needsAttention: "Needs attention",
      search: "Search",
      searchPlaceholder: "Search name, kind or model",
      allLocations: "All locations",
      kind: "Kind",
      allKinds: "All kinds",
      noMatchTitle: "No device matches",
      noMatchDescription: "Change the search or the filters.",
      clearFilters: "Clear filters",
    },
    roleActions: {
      addGateway: "add a gateway",
      readActivity: "read activity",
      settleTask: "mark a task result as checked",
      resumeDevice: "resume a device",
      requestPause: "request a pause",
      confirmDevice: "confirm a device",
      moveDevice: "move a device",
      renameDevice: "rename a device",
      renameGateway: "rename a gateway",
      revokeGateway: "revoke a gateway",
      revokeDevice: "revoke a device",
      liftRestriction: "lift a restriction",
      restrictDevice: "restrict a device",
      setLimits: "set a sensor's limits",
      seeSnapshots: "see camera snapshots",
      turnOnSnapshots: "turn on snapshots",
      turnOffSnapshots: "turn off snapshots",
    },
    role: {
      cannot: (action: string) => `You cannot ${action} yet`,
      needs: (need: string, have: string, settings: string) =>
        `This action needs the ${need} role. You have the ${have} role. Ask an owner of this workspace to change your role in ${settings}.`,
    },
    alerts: {
      lead: "A gateway with no task reaches Slack only while the shop is open, after the delay. The Hours & roster page sets the opening hours. A lost connection or a fault during a task reaches Slack at once.",
      delay: "Delay in minutes",
      saveFailed: "The delay did not save.",
    },
    drawer: {
      currentWork: (work: string) => `Current work: ${work}`,
      subtitle: (hardware: string, station: string) =>
        `${hardware}, ${station}`,
      changeFailed:
        "The change did not save. Read the device again and try again.",
      activity: "Activity",
      askActivity: "Ask for access to activity",
      emergencyStop: "Emergency stop stays on the machine.",
      settle: {
        label: "Mark as checked…",
        question: (name: string) => `Did a person check ${name} in the shop?`,
        consequence:
          "Kiji Pantry then treats its last task as closed. Pantry repeats nothing.",
        confirm: "Mark as checked",
        done: "Task result marked as checked.",
      },
      resume: {
        label: "Resume…",
        question: (name: string) => `Resume ${name}?`,
        consequence:
          "Check that the area around it is clear. Kiji Pantry can send it new tasks after this.",
        confirm: "Resume",
        done: (name: string) => `${name} resumed.`,
      },
      pause: "Request pause",
      pauseRequested: "Pause requested. New work on this device stopped.",
      station: "Station",
      chooseStation: "Choose a station",
      stationHint: "The station decides which runs can use this device.",
      name: "Name",
      checkSerial: (serial: string | null) =>
        `Check the serial number on the machine before you confirm it.${
          serial === null ? "" : ` It should read ${serial}.`
        }`,
      checkSensor: (serial: string | null) =>
        `Check that this is your sensor before you confirm it.${
          serial === null
            ? ""
            : ` Its board name or serial number is ${serial}.`
        }`,
      confirmDevice: "Confirm device",
      active: (name: string) => `${name} is active.`,
      nameAndStation: "Name and station",
      movedTo: (name: string, station: string) =>
        `${name} is at ${station} now.`,
      nameSaved: "Name saved.",
      access: "Access",
      revoke: {
        label: "Revoke access…",
        question: (name: string) => `Revoke ${name}?`,
        gateway:
          "Its connection closes and Kiji Pantry refuses its credential within 5 seconds. Its devices lose access too.",
        device:
          "Kiji Pantry sends it no more work. A task that runs now becomes result unknown.",
        sensor:
          "Kiji Pantry keeps no more readings of it, and its alerts stop. You cannot undo this. To use a Wi-Fi board again, give it a new node name.",
        confirm: "Revoke access",
        done: (name: string) => `${name} has no access now.`,
      },
      restrict: {
        label: "Restrict…",
        question: (name: string) => `Restrict ${name}?`,
        consequence:
          "Kiji Pantry sends it no new task. A task that runs now continues.",
        reason: "Reason",
        confirm: "Restrict device",
        done: (name: string) =>
          `${name} is restricted. Kiji Pantry sends it no new task.`,
      },
      lift: "Lift restriction",
      lifted: "Restriction lifted.",
    },
    snapshots: {
      title: "Snapshots",
      saveFailed: "The change did not save. Try again.",
      on: "Snapshots are on.",
      off: "Snapshots are off.",
      cameraFailed: "The camera cannot send an image now. Check its gateway.",
      willSend: "The camera will send the image in a few seconds.",
      offLead: "Snapshots are off. This camera sends no image to Kiji.",
      turnOnLabel: "Turn on snapshots…",
      turnOnQuestion: "Turn on snapshots for this workspace?",
      turnOnConsequence: `An image of staff is personal data. Check your privacy duties and tell your staff first. A camera sends one still image on a fault or when a person asks. ${SNAPSHOT_RETENTION_EN}`,
      turnOn: "Turn on snapshots",
      askAccess: "Ask for access to snapshots",
      retention: SNAPSHOT_RETENTION_EN,
      take: "Take a snapshot",
      turnOff: "Turn off snapshots",
      readFailed: "The snapshots could not be read.",
      alt: (time: string) => `The camera at ${time}`,
      faultAsked: "A fault asked for this image.",
      personAsked: "A person asked for this image.",
    },
    activity: {
      readFailed: "Activity could not be read.",
      nothing: "Nothing is recorded yet.",
    },
    /** The parts of the bar above the list. */
    fleet: {
      ready: "Ready",
      busy: "Busy",
      needsAttention: "Needs attention",
      other: "Other",
    },
    /** The last 24 hours of a device, and the charts of what it measured. */
    history: {
      title: "Last 24 hours",
      states: { fault: "Fault", paused: "Paused", offline: "Offline" },
      stateFor: (state: string, time: string) => `${state} for ${time}`,
      minutes: (count: number) => `${count} min`,
      hours: (count: number) => `${count} h`,
      nothing: "No fault, pause or lost connection",
      since: (time: string) => `Since ${time}`,
      stripLabel: (line: string) => `Last 24 hours: ${line}`,
      readingAt: (value: string, time: string) => `${value} at ${time}`,
      faultAt: (time: string) => `Fault, ${time}`,
      chartLabel: (name: string, from: string, to: string) =>
        `${name} from ${from} to ${to}`,
    },
    limits: {
      title: "Limits",
      none: "No limit. A reading raises no fault.",
      above: (measure: string, value: string, wait: string) =>
        `${measure}: above ${value}${wait}`,
      below: (measure: string, value: string, wait: string) =>
        `${measure}: below ${value}${wait}`,
      door: (wait: string) => `Door: open${wait}`,
      wait: (minutes: number) => (minutes === 0 ? "" : ` for ${minutes} min`),
      notInForce: "The gateway does not use these limits yet.",
      change: "Change limits",
      aboveLabel: "Above",
      belowLabel: "Below",
      doorLabel: "Door open",
      forLabel: "for",
      minutesLabel: "min",
      valueOf: (measure: string, side: string) => `${measure}, ${side}`,
      minutesOf: (measure: string, side: string) =>
        `${measure}, ${side}, minutes`,
      invalid: "Give each limit as a number.",
      tooMany: (count: number) => `One sensor takes ${count} limits.`,
      saveLimits: "Save limits",
      saved: "The limits are saved.",
    },
    manage: {
      manageIn: (page: string) => `Manage in ${page}`,
      macBefore: "Admins manage this Mac in the voice control menu of ",
      macAfter: ".",
    },
    facts: {
      lastHeard: "Last heard",
      paired: "Paired",
      enrollment: "Enrollment",
      enrolled: "Enrolled",
      serviceVersion: "Service version",
      speechModel: "Speech model",
      speechEngine: "Speech engine",
      hostname: "Hostname",
      privateAddress: "Private address",
      squareConnection: "Square connection",
      device: "Device",
      simulated: "Simulated",
      version: "Version",
      connection: "Connection",
      health: "Health",
      model: "Model",
      serial: "Serial",
      firmware: "Firmware",
      capabilities: "Capabilities",
      capabilityList: (labels: string, revision: number) =>
        `${labels} (revision ${revision})`,
      deviceSaid: "The device said",
      quoted: (text: string) => `"${text}"`,
    },
    gateway: {
      steps: {
        place: "Place",
        install: "Install",
        confirm: "Confirm",
        done: "Done",
      },
      stepOf: (step: number, total: number) => `Step ${step} of ${total}`,
      connectedTitle: "The gateway is connected",
      finish: "Done",
      doneText: (active: number, waiting: number) => {
        const confirmed = `${active} ${active === 1 ? "device is" : "devices are"} active`;
        const left = waiting === 0 ? "" : `, and ${waiting} stay pending`;
        const rule =
          active + waiting === 1
            ? "It takes no work until a physical run names it."
            : "They take no work until a physical run names them.";
        return `${confirmed}${left}. ${rule}`;
      },
      unanswered:
        "Pantry did not answer. Check your connection, then try again.",
      invalidLocation:
        "The gateway could not start. Use letters and numbers in the location.",
      startFailed: "The gateway could not start. Try again.",
      placeTitle: "Where is this gateway?",
      placeLead:
        "A gateway is a small computer in the shop. It connects your devices to Kiji Pantry, and it dials out, so the shop opens no port.",
      name: "Gateway name",
      namePlaceholder: "Bakery gateway",
      continue: "Continue",
      installTitle: "Run this command on the gateway",
      codeEnds: (time: string) =>
        `The code works one time. It ends at ${time}.`,
      copied: "Copied",
      copyCommand: "Copy command",
      copyByHand: "Select the command and copy it by hand.",
      waiting: "Waiting for the gateway to connect.",
      expiredTitle: "The code ended",
      expiredLead:
        "The gateway did not connect before the code ended. Make a new code, then run the new command on the gateway.",
      newCode: "Make a new code",
      confirmTitle: "Confirm what the gateway found",
      confirmLead:
        "A found device stays pending until you confirm it. Check each serial number on the device.",
      noneFound: "The gateway reports no device yet.",
      confirmName: (name: string) => `Confirm ${name}`,
      nameFor: (name: string) => `Name for ${name}`,
      serial: (serial: string) => `, serial ${serial}`,
      stationFor: (name: string) => `Station for ${name}`,
      notSaved: "A device did not save. Try again.",
      finishWithout: "Finish without confirming",
      confirmCount: (count: number) => `Confirm ${devicesEnglish(count)}`,
    },
  },
  ja: {
    cancel: "キャンセル",
    close: "閉じる",
    save: "保存",
    tryAgain: "再試行",
    notReported: "未報告",
    location: "場所",
    addGateway: "ゲートウェイを追加",
    alertTimes: "通知時間",
    kinds: KINDS_JA,
    groups: KINDS_JA,
    hardware: {
      cobot: "協働ロボット",
      appliance: "機器",
      servo: "サーボ",
      relay: "リレー",
      camera: "カメラ",
      receipt_printer: "レシートプリンター",
      other: "デバイス",
    },
    stations: {
      station_bakery: "ベーカリー",
      station_bar: "ドリンク",
    },
    noStation: "持ち場が未設定",
    connection: {
      connected: "接続済み",
      quiet: "応答なし",
      offline: "オフライン",
      unknown: "不明",
      closed: "切断",
      never_connected: "未接続",
      managed_by_provider: "提供元が管理",
    },
    health: {
      ok: "正常",
      warning: "警告",
      fault: "故障",
    },
    door: { open: "開", closed: "閉" },
    status: {
      notConnectedYet: "未接続",
      waitingForInstall: "インストール待ち",
      cannotTakePayments: "決済できません",
      checkSquare: "Square の接続を確認",
      managedBySquare: "Square で管理",
      updateNeeded: "更新が必要",
      busy: "稼働中",
      restricted: "制限中",
      paused: "一時停止中",
      resultUnknown: "結果不明",
    },
    reasons: {
      savedCopy: "保存済みの内容を表示しています",
      openScreenPage: "デバイスで画面のページを開いてください",
      installNotFinished: "インストールのコマンドがまだ終わっていません",
      fallbackVoice: "音声コマンドは予備のサービスを使います",
      assignmentRetired: "割り当てが終了しています",
      simulated: "テスト用の模擬端末",
      accessRemoved: "アクセスが削除されています",
      devicesBehind: (count) => `配下に${count}台`,
      belowVersion: "バージョンがサポート対象より古いです",
      noRecentMessage: "最近の通信がありません。新しい作業は停止しています",
      checkPower: "電源とネットワークを確認してください",
      checkGatewayOn: "ゲートウェイの電源が入っているか確認してください",
      personRestricted: "担当者が制限しました",
      faultReported: "デバイスが故障を報告しています",
      warningReported: "デバイスが警告を報告しています",
      faultCode: (code) => `デバイスが故障 ${code} を報告しています`,
      knownCode: (code) => {
        switch (code) {
          case "ABOVE_LIMIT":
            return "測定値が上限を超えています";
          case "BELOW_LIMIT":
            return "測定値が下限を下回っています";
          case "DOOR_OPEN":
            return "ドアが開いたままです";
          case "OFFLINE":
            return "センサーがオフラインです";
          case "SILENT":
            return "センサーから送信がありません";
          case "BATTERY_LOW":
            return "電池残量が少なくなっています";
          default:
            return null;
        }
      },
      pauseConfirmed: "担当者が再開するまで、新しい作業は停止しています",
      pauseUnconfirmed:
        "新しい作業は停止しています。ゲートウェイはまだ一時停止を確認していません",
      cannotHear: (gateway) => `${gateway} から応答がありません`,
      doNotRepeat: "担当者が確認するまで、タスクを繰り返さないでください",
    },
    answers: {
      ready: "実機の工程がこのデバイスを指定すると、次のタスクを受けられます。",
      not_applicable:
        "このデバイスは状態を報告します。キッチンのタスクは受けません。",
      busy: "このデバイスは今タスクを実行中です。このタスクが終わると、次のタスクを受けられます。",
      pending:
        "ゲートウェイがこのデバイスを見つけました。担当者が確定するまで、作業を受けません。",
      pendingSensor:
        "ゲートウェイがこのセンサーを見つけました。担当者が確定するまで、Kiji Pantry はアラートを送りません。",
      restricted:
        "担当者がこのデバイスを制限しました。管理者が解除するまで、Kiji Pantry は新しいタスクを送りません。",
      revoked:
        "このデバイスにはアクセス権がなく、Kiji Pantry はタスクを送りません。",
      fault:
        "このデバイスが故障を報告しているため、Kiji Pantry は新しいタスクを送りません。店内で機械を確認してください。",
      paused:
        "担当者が再開するまで、Kiji Pantry はこのデバイスへの新しい作業を停止しています。",
      connection_lost:
        "Kiji Pantry はこのデバイスから応答を受け取れないため、新しいタスクを送りません。デバイスはまだ動いている可能性があります。",
      result_unknown:
        "Kiji Pantry は前回のタスクが終わったかどうか分かりません。機械を確認してから、結果を確認済みにしてください。",
    },
    credential: {
      degraded: "Square が問題を報告しています",
      reauth_required: "Square に再ログインが必要です",
      disabled: "接続はオフです",
      revoked: "Square へのアクセスが削除されています",
      unavailable: "Kiji Pantry は接続を読み込めません",
    },
    speechModel: {
      loaded: "音声モデルを読み込み済み",
      loading: "音声モデルを読み込み中",
      downloading: "音声モデルをダウンロード中",
      unloaded: "音声モデルはメモリにありません",
      none: "音声モデルなし",
    },
    speechModelNotReported: "音声モデルは未報告",
    heard: {
      never: "なし",
      notTracked: "記録なし",
      justNow: "たった今",
      minutesAgo: (minutes) => `${minutes}分前`,
    },
    page: {
      loading: "デバイスを読み込み中",
      readFailed: "デバイスを読み込めませんでした。",
      alertTimesSaved: "通知時間を保存しました。",
      unreadable: (kinds) =>
        `Pantry は${unique(kinds.map((kind) => KINDS_JA[kind])).join(
          "と",
        )}を読み込めませんでした。この一覧は不完全な場合があります。`,
      stale: (time) =>
        `一覧を更新できませんでした。${time}時点の内容を表示しています。`,
      emptyTitle: "デバイスはまだありません",
      emptyDescription:
        "キッチンのデバイスには、ゲートウェイを追加してください。メニュー画面と決済端末は、ペアリングするとここに表示されます。",
      openPage: (page) => `${page}を開く`,
      count: (total) => `デバイス${total}台`,
      statesLabel: (total) => `デバイス${total}台の状態`,
      filterByAttention: "要確認で絞り込み",
      all: "すべて",
      needsAttention: "要確認",
      search: "検索",
      searchPlaceholder: "名前、種類、モデルで検索",
      allLocations: "すべての場所",
      kind: "種類",
      allKinds: "すべての種類",
      noMatchTitle: "一致するデバイスはありません",
      noMatchDescription: "検索語か絞り込みを変更してください。",
      clearFilters: "絞り込みを解除",
    },
    roleActions: {
      addGateway: "ゲートウェイを追加する",
      readActivity: "アクティビティを見る",
      settleTask: "タスクの結果を確認済みにする",
      resumeDevice: "デバイスを再開する",
      requestPause: "一時停止を依頼する",
      confirmDevice: "デバイスを確定する",
      moveDevice: "デバイスの持ち場を変える",
      renameDevice: "デバイスの名前を変える",
      renameGateway: "ゲートウェイの名前を変える",
      revokeGateway: "ゲートウェイのアクセスを取り消す",
      revokeDevice: "デバイスのアクセスを取り消す",
      liftRestriction: "制限を解除する",
      restrictDevice: "デバイスを制限する",
      setLimits: "センサーのしきい値を設定する",
      seeSnapshots: "カメラのスナップショットを見る",
      turnOnSnapshots: "スナップショットをオンにする",
      turnOffSnapshots: "スナップショットをオフにする",
    },
    role: {
      cannot: (action) => `${action}権限がまだありません`,
      needs: (need, have, settings) =>
        `この操作には「${need}」の役割が必要です。現在の役割は「${have}」です。このワークスペースのオーナーに、${settings}で役割を変更するよう依頼してください。`,
    },
    alerts: {
      lead: "タスクのないゲートウェイの通知は、営業時間中に、待ち時間の後でだけ Slack に届きます。営業時間は「営業時間とシフト」ページで設定します。タスク中の接続切れや故障は、すぐに Slack に届きます。",
      delay: "待ち時間（分）",
      saveFailed: "待ち時間を保存できませんでした。",
    },
    drawer: {
      currentWork: (work) => `現在の作業：${work}`,
      subtitle: (hardware, station) => `${hardware}・${station}`,
      changeFailed:
        "変更を保存できませんでした。デバイスを読み込み直して、もう一度お試しください。",
      activity: "アクティビティ",
      askActivity: "アクティビティへのアクセスを依頼",
      emergencyStop: "非常停止は機械本体で行います。",
      settle: {
        label: "確認済みにする…",
        question: (name) => `店内で担当者が${name}を確認しましたか？`,
        consequence:
          "Kiji Pantry は前回のタスクを完了として扱います。Pantry は何も繰り返しません。",
        confirm: "確認済みにする",
        done: "タスクの結果を確認済みにしました。",
      },
      resume: {
        label: "再開…",
        question: (name) => `${name}を再開しますか？`,
        consequence:
          "周囲に人や物がないことを確認してください。この後、Kiji Pantry は新しいタスクを送れます。",
        confirm: "再開",
        done: (name) => `${name}を再開しました。`,
      },
      pause: "一時停止を依頼",
      pauseRequested:
        "一時停止を依頼しました。このデバイスの新しい作業は停止しています。",
      station: "持ち場",
      chooseStation: "持ち場を選択",
      stationHint: "持ち場によって、このデバイスを使える工程が決まります。",
      name: "名前",
      checkSerial: (serial) =>
        `確定する前に、機械のシリアル番号を確認してください。${
          serial === null ? "" : `「${serial}」と表示されているはずです。`
        }`,
      checkSensor: (serial) =>
        `確定する前に、ご自分のセンサーであることを確認してください。${
          serial === null
            ? ""
            : `ボード名またはシリアル番号は「${serial}」です。`
        }`,
      confirmDevice: "デバイスを確定",
      active: (name) => `${name}を有効にしました。`,
      nameAndStation: "名前と持ち場",
      movedTo: (name, station) => `${name}の持ち場を${station}に変えました。`,
      nameSaved: "名前を保存しました。",
      access: "アクセス",
      revoke: {
        label: "アクセスを取り消す…",
        question: (name) => `${name}のアクセスを取り消しますか？`,
        gateway:
          "接続が閉じ、Kiji Pantry は5秒以内にその認証情報を拒否します。配下のデバイスもアクセスを失います。",
        device:
          "Kiji Pantry はこれ以上作業を送りません。実行中のタスクは結果不明になります。",
        sensor:
          "Kiji Pantry はこのセンサーの計測値を今後保存せず、アラートも止まります。この操作は元に戻せません。Wi-Fi ボードをもう一度使うには、新しいノード名を付けてください。",
        confirm: "アクセスを取り消す",
        done: (name) => `${name}のアクセスを取り消しました。`,
      },
      restrict: {
        label: "制限…",
        question: (name) => `${name}を制限しますか？`,
        consequence:
          "Kiji Pantry は新しいタスクを送りません。実行中のタスクは続きます。",
        reason: "理由",
        confirm: "デバイスを制限",
        done: (name) =>
          `${name}を制限しました。Kiji Pantry は新しいタスクを送りません。`,
      },
      lift: "制限を解除",
      lifted: "制限を解除しました。",
    },
    snapshots: {
      title: "スナップショット",
      saveFailed: "変更を保存できませんでした。もう一度お試しください。",
      on: "スナップショットをオンにしました。",
      off: "スナップショットをオフにしました。",
      cameraFailed:
        "カメラは今、画像を送れません。ゲートウェイを確認してください。",
      willSend: "数秒後にカメラが画像を送ります。",
      offLead:
        "スナップショットはオフです。このカメラは Kiji に画像を送りません。",
      turnOnLabel: "スナップショットをオンにする…",
      turnOnQuestion: "このワークスペースでスナップショットをオンにしますか？",
      turnOnConsequence: `スタッフが写った画像は個人情報です。先にプライバシー上の義務を確認し、スタッフに知らせてください。カメラは、故障時か担当者の依頼時に静止画を1枚送ります。${SNAPSHOT_RETENTION_JA}`,
      turnOn: "スナップショットをオンにする",
      askAccess: "スナップショットへのアクセスを依頼",
      retention: SNAPSHOT_RETENTION_JA,
      take: "スナップショットを撮る",
      turnOff: "スナップショットをオフにする",
      readFailed: "スナップショットを読み込めませんでした。",
      alt: (time) => `${time}のカメラ画像`,
      faultAsked: "故障によって撮影された画像です。",
      personAsked: "担当者の依頼で撮影された画像です。",
    },
    activity: {
      readFailed: "アクティビティを読み込めませんでした。",
      nothing: "まだ記録はありません。",
    },
    fleet: {
      ready: "準備完了",
      busy: "稼働中",
      needsAttention: "要確認",
      other: "その他",
    },
    history: {
      title: "過去24時間",
      states: { fault: "故障", paused: "一時停止", offline: "オフライン" },
      stateFor: (state, time) => `${state} ${time}`,
      minutes: (count) => `${count}分`,
      hours: (count) => `${count}時間`,
      nothing: "故障、一時停止、通信の切断はありません",
      since: (time) => `${time}から`,
      stripLabel: (line) => `過去24時間: ${line}`,
      readingAt: (value, time) => `${time}時点 ${value}`,
      faultAt: (time) => `故障 ${time}`,
      chartLabel: (name, from, to) => `${name} ${from}〜${to}`,
    },
    limits: {
      title: "しきい値",
      none: "しきい値はありません。計測値で故障になりません。",
      above: (measure, value, wait) => `${measure}：${value} を超える${wait}`,
      below: (measure, value, wait) => `${measure}：${value} を下回る${wait}`,
      door: (wait) => `ドア：開いたまま${wait}`,
      wait: (minutes) => (minutes === 0 ? "" : `（${minutes}分以上）`),
      notInForce: "ゲートウェイはまだこのしきい値を使っていません。",
      change: "しきい値を変える",
      aboveLabel: "上限",
      belowLabel: "下限",
      doorLabel: "ドアが開いたまま",
      forLabel: "継続",
      minutesLabel: "分",
      valueOf: (measure, side) => `${measure}、${side}`,
      minutesOf: (measure, side) => `${measure}、${side}、分`,
      invalid: "しきい値は数値で入力してください。",
      tooMany: (count) => `1つのセンサーのしきい値は${count}件までです。`,
      saveLimits: "しきい値を保存",
      saved: "しきい値を保存しました。",
    },
    manage: {
      manageIn: (page) => `${page}で管理`,
      macBefore: "管理者は",
      macAfter: "の音声操作メニューでこの Mac を管理します。",
    },
    facts: {
      lastHeard: "最終通信",
      paired: "ペアリング日時",
      enrollment: "登録状態",
      enrolled: "登録済み",
      serviceVersion: "サービスのバージョン",
      speechModel: "音声モデル",
      speechEngine: "音声エンジン",
      hostname: "ホスト名",
      privateAddress: "プライベートアドレス",
      squareConnection: "Square の接続",
      device: "デバイス",
      simulated: "模擬",
      version: "バージョン",
      connection: "接続",
      health: "状態",
      model: "モデル",
      serial: "シリアル番号",
      firmware: "ファームウェア",
      capabilities: "機能",
      capabilityList: (labels, revision) => `${labels}（版${revision}）`,
      deviceSaid: "デバイスのメッセージ",
      quoted: (text) => `「${text}」`,
    },
    gateway: {
      steps: {
        place: "場所",
        install: "インストール",
        confirm: "確定",
        done: "完了",
      },
      stepOf: (step, total) => `ステップ ${step}/${total}`,
      connectedTitle: "ゲートウェイが接続されました",
      finish: "完了",
      doneText: (active, waiting) =>
        `${active}台のデバイスが有効になりました${
          waiting === 0 ? "" : `。${waiting}台は保留中のままです`
        }。実機の工程が指定するまで、作業を受けません。`,
      unanswered:
        "Pantry から応答がありませんでした。接続を確認してから、もう一度お試しください。",
      invalidLocation:
        "ゲートウェイを開始できませんでした。場所には文字と数字を使ってください。",
      startFailed:
        "ゲートウェイを開始できませんでした。もう一度お試しください。",
      placeTitle: "このゲートウェイはどこにありますか？",
      placeLead:
        "ゲートウェイは店内に置く小型のコンピューターです。デバイスを Kiji Pantry に接続します。外向きに接続するため、お店でポートを開ける必要はありません。",
      name: "ゲートウェイの名前",
      namePlaceholder: "ベーカリーのゲートウェイ",
      continue: "次へ",
      installTitle: "ゲートウェイでこのコマンドを実行してください",
      codeEnds: (time) =>
        `このコードは1回だけ使えます。有効期限は${time}です。`,
      copied: "コピーしました",
      copyCommand: "コマンドをコピー",
      copyByHand: "コマンドを選択して、手動でコピーしてください。",
      waiting: "ゲートウェイの接続を待っています。",
      expiredTitle: "コードの有効期限が切れました",
      expiredLead:
        "有効期限までにゲートウェイが接続しませんでした。新しいコードを作り、新しいコマンドをゲートウェイで実行してください。",
      newCode: "新しいコードを作る",
      confirmTitle: "ゲートウェイが見つけたデバイスを確定",
      confirmLead:
        "見つかったデバイスは、確定するまで保留中のままです。各デバイスのシリアル番号を確認してください。",
      noneFound: "ゲートウェイはまだデバイスを報告していません。",
      confirmName: (name) => `${name}を確定`,
      nameFor: (name) => `${name}の名前`,
      serial: (serial) => `、シリアル番号 ${serial}`,
      stationFor: (name) => `${name}の持ち場`,
      notSaved: "保存できなかったデバイスがあります。もう一度お試しください。",
      finishWithout: "確定せずに終了",
      confirmCount: (count) => `${count}台を確定`,
    },
  },
});

export type DevicesWords = (typeof DEVICES_MESSAGES)["en"];

/** An action that needs a role. The role dialog names it. */
export type RoleAction = keyof DevicesWords["roleActions"];
