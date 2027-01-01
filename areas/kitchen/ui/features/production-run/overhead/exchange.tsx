import React from "react";
import { createPortal } from "react-dom";
import { X, Play, Pause, RotateCcw } from "lucide-react";
import { assertNever, errorMessage } from "@kiji-kinetics/std";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useMessages } from "@kiji-kinetics/ui/language";
import { RecipeAuthorForm, RecipeChoice } from "../shared/recipe-form";
import { ENGINE_LIMIT_MS } from "../execution-client";
import {
  runExchange,
  type Frame,
  type Report,
  type Scenario,
  type Status,
} from "./run";
import type { Camera, OverheadScene } from "./scene.mjs";
import "./exchange.css";

const MESSAGES = defineMessages({
  en: {
    title: "Two-arm overhead gantry",
    equipment: "2 FR10 arms · MuJoCo 4.0",
    millimetres: "mm",
    intro:
      "Two FR10 arms share a rail and exchange pie trays at one oven. Run the 39.5-second cycle in this browser.",
    case: "Simulation",
    run: "Run exchange",
    close: "Close",
    stop: "Stop and close",
    play: "Play",
    pause: "Pause",
    replay: "Replay",
    seek: "Replay time",
    slow: "Quarter speed",
    scenarios: {
      exchange: "Oven exchange",
      "heavy-tray": "Heavy fresh tray · 3.08 kg",
      "low-friction": "Heavy tray · reduced friction",
      "slipping-tray": "Heavy tray · severe slip",
      "off-centre": "Off-centre load · empty right tin",
      "retry-pickup": "Retry pickup · 2 mm too deep",
      "hot-tray": "Hot baked tray · 180 °C",
      "hot-offset": "Hot tray · misaligned",
      "uneven-heat": "Uneven heat · misaligned tray",
      "cycle-1": "Restrained cooling · 1 prior cycle",
      "cycle-12": "Restrained cooling · 12 prior cycles",
      "warped-tab": "Warped tab · 0.25° after 12 cycles",
      "bent-tab": "Bent tab · 1° after 12 cycles",
      "blocked-view": "Retry pickup · blocked camera",
      "missed-pickup": "Tray 6 mm too deep",
      "missed-latch": "Missed door latch",
      "low-rack": "Cooling rack 1 mm too low",
      "missing-rack": "Missing cooling rack",
      "wrist-conflict": "Wrist collision",
    },
    cameras: {
      follow: "Follow",
      loader: "Loader",
      unloader: "Unloader",
      overview: "Overview",
      mouth: "Oven",
      rack: "Rack",
      latch: "Latch",
      overhead: "Top",
    },
    starting: "Loading the workcell…",
    running: "Simulating",
    completed: "Exchange complete",
    stopped: "Simulation stopped",
    wristContact: "Collision between the loader and unloader wrists",
    missedTray: "The unloader missed the baked tray tab",
    missedLatch: "The loader missed the latch tab",
    failed: "Simulation unavailable",
    timeout: "The engine timed out.",
    clearance: "Minimum arm clearance",
    unsupported:
      "The destination cannot support the tray. The jaws stayed closed.",
    weakGrip: "The pads did not establish a stable grip.",
    misaligned:
      "The gripper could not align with the tab. The tray stayed on the oven rails.",
    tabNote:
      "This test adds a bent pickup tab to a tray after 12 heat cycles. Use the unloader camera to watch the head pivot as the pads close.",
    head: "Head roll",
    motor: "Pivot",
    motorHint:
      "Filtered motor torque at the pivot. The guide relieves torque while the rails or rack support the tray.",
    target: "Target",
    angleScale: "Angle ×40",
    slip: "The tray tab slipped past the 0.65 mm limit. The jaws stayed closed.",
    reviewStop: "Review last second",
    reviewRetry: "Review retry",
    reviewAlignment: "Review alignment",
    cameraLost: "The wrist camera lost sight of the tab. The jaws stayed open.",
    cameraUncertain: "The tab position estimates disagree. The arm stopped.",
    samples: "samples",
    spread: "spread",
    heatMap: "Heat map",
    heatLabel: "Front to rear · °C",
    deck: "Deck",
    rim: "Rim",
    profile: "Side view · 150× vertical",
    edges:
      "Green shows the left edge. Blue shows the right. The dashed line shows the centre with heat alone.",
    twist: "Twist",
    twistHint:
      "Difference in left-to-right height drop from front to rear, across the nominal 400 mm width",
    cold: "Unloaded · 22 °C · 800×",
    coldChart: "Cold shape at 800× vertical scale and permanent twist by cycle",
    count: "Cycle",
    cycle: "Cold inspection cycle",
    residual: "Permanent twist",
    cycleNote:
      "Stress test with estimated fold strength. The tray was held flat while opposite corners cooled rapidly. Inspect the unloaded shape after each cycle.",
    freeBow: "Heat alone",
    freeHint: "Bend from uneven cooling if nothing holds the tray flat",
    opening: "Missed grip · Opening jaws",
    aligning: "Aligning with tab",
    regripping: "Closing jaws again",
    recovered: "Grip confirmed on retry",
    unsupportedRetry: "Cannot retry without open jaws and stable rail support.",
    hotDimensions: "Baked tray · starts at 180 °C",
    correction: "Wrist correction",
    peak: "Peak support",
    peakHint: "Highest force on the oven rails and rack, sampled at 4 kHz",
    gap: "Gap",
    details: "Grip details",
    pads: "Squeeze",
    padHint: "Force along each jaw’s closing axis",
    travel: "Compression",
    flex: "Pad flex",
    flexHint: "Mean downward displacement of the two pad faces",
    bow: "Tray bow",
    bowHint:
      "Distance from the tray centre to the line between its front and rear edges",
    drop: "Tab drop",
    dropHint: "Downward movement of the tray tab relative to the pad faces",
    sensor: "Sensor",
    sensorHint:
      "Simulated lift signal with 10 ms delay, noise and drift. The arm filters this signal for assistance.",
    prep: "Prep",
    share: "Share of upward force at the tray",
    roll: "Roll",
    rollHint:
      "Torque from the pads about the tray’s front-to-back axis. Positive means more lift on the left.",
    sides: "L/R",
    sidesHint:
      "Upward force on the left and right halves, viewed from the tray tab",
    pickup: "Pickup",
    landing: "Set-down",
    lift: "Lift",
    liftHint: "Vertical force from both pads on the tray",
    assist: "Assist",
    assistHint: "Vertical force the arm applies to compensate for the load",
    shelf: "Oven rails",
    rack: "Rack",
    newtons: "N",
    tilt: "Tilt",
    error: "Placement error",
    door: "Door",
    sim: "Simulation only · Estimated drive and contact parameters",
  },
  ja: {
    title: "天井ガントリーの2台連動",
    equipment: "FR10 2台 · MuJoCo 4.0",
    millimetres: "mm",
    intro:
      "1本のレールを共有するFR10がパイの天板を入れ替えます。39.5秒の動作をこのブラウザーで計算します。",
    case: "シミュレーション",
    run: "入れ替えを実行",
    close: "閉じる",
    stop: "停止して閉じる",
    play: "再生",
    pause: "一時停止",
    replay: "もう一度再生",
    seek: "再生時間",
    slow: "4分の1倍速",
    scenarios: {
      exchange: "天板の入れ替え",
      "heavy-tray": "重い天板（焼成前 3.08 kg）",
      "low-friction": "重い天板（摩擦低下）",
      "slipping-tray": "重い天板（大きな滑り）",
      "off-centre": "偏荷重（右の型が空）",
      "retry-pickup": "再把持（天板が奥に2 mmずれた場合）",
      "hot-tray": "焼成後の天板（180 °C）",
      "hot-offset": "高温の天板（位置ずれ）",
      "uneven-heat": "温度差のある天板（位置ずれ）",
      "cycle-1": "拘束冷却を1回行った天板",
      "cycle-12": "拘束冷却を12回行った天板",
      "warped-tab": "拘束冷却12回・タブの傾き 0.25°",
      "bent-tab": "拘束冷却12回・タブの傾き 1°",
      "blocked-view": "再把持（カメラの視界不良）",
      "missed-pickup": "天板が奥に6 mmずれた場合",
      "missed-latch": "取っ手の把持失敗",
      "low-rack": "冷却ラックが1 mm低い場合",
      "missing-rack": "冷却ラックなし",
      "wrist-conflict": "手首の衝突",
    },
    cameras: {
      follow: "追従",
      loader: "投入側",
      unloader: "取出側",
      overview: "全体",
      mouth: "オーブン",
      rack: "ラック",
      latch: "取っ手",
      overhead: "上面",
    },
    starting: "設備を読み込み中…",
    running: "計算中",
    completed: "入れ替え完了",
    stopped: "シミュレーション停止",
    wristContact: "投入側と取出側の手首が衝突しました",
    missedTray: "取出側が焼成済みの天板のタブをつかめませんでした",
    missedLatch: "投入側が扉の取っ手をつかめませんでした",
    failed: "実行できません",
    timeout: "計算がタイムアウトしました。",
    clearance: "アーム間の最小距離",
    unsupported:
      "天板を支える面がないため、グリッパーを閉じたまま停止しました。",
    weakGrip: "両側の把持力が安定しませんでした。",
    misaligned:
      "グリッパーがタブの傾きに追従できません。天板は炉内レール上にあります。",
    tabNote:
      "12回の加熱冷却後、把持タブに傾きを加えた試験です。取り出し側のカメラで、パッドを閉じる際のヘッドの動きを確認できます。",
    head: "ヘッド角度",
    motor: "軸トルク",
    motorHint:
      "回転軸のモータートルクの平滑値。レールやラックが天板を支える間にトルクを減らします。",
    target: "目標",
    angleScale: "角度40倍",
    slip: "天板のタブの滑りが上限の0.65 mmに達したため、グリッパーを閉じたまま停止しました。",
    reviewStop: "停止前の1秒を再生",
    reviewRetry: "再把持を再生",
    reviewAlignment: "角度調整を再生",
    cameraLost:
      "手首カメラがタブを見失ったため、グリッパーを開いたまま停止しました。",
    cameraUncertain: "タブの位置の推定値が一致しないため停止しました。",
    samples: "回の観測",
    spread: "ばらつき",
    heatMap: "温度分布",
    heatLabel: "手前から奥・°C",
    deck: "底面",
    rim: "縁",
    profile: "側面・高さ方向150倍",
    edges: "緑は左端、青は右端、破線は熱だけによる中央の変形です。",
    twist: "ねじれ",
    twistHint: "幅400 mmでの左右の高低差を手前と奥で比較した値",
    cold: "22 °C・無荷重・800倍",
    coldChart: "冷却後の形状（高さ方向800倍）と残留ねじれの推移",
    count: "回数",
    cycle: "冷却後の検査回数",
    residual: "残留ねじれ",
    cycleNote:
      "負荷試験では天板を平らに固定し、対角の2か所を急冷します。スライダーで各回の固定解除・冷却後の形状を確認できます。",
    freeBow: "熱による反り",
    freeHint: "天板を拘束せずに冷却したときの反り",
    opening: "把持失敗・グリッパーを開いています",
    aligning: "タブに位置合わせ中",
    regripping: "グリッパーを再び閉じています",
    recovered: "再把持を確認",
    unsupportedRetry:
      "グリッパーの開きとレールの支持が確保できず、再把持を中止しました。",
    hotDimensions: "焼成後の天板・初期温度 180 °C",
    correction: "手首位置の補正",
    peak: "最大支持力",
    peakHint: "4 kHzで計算した炉内レールとラックの最大支持力",
    gap: "開き幅",
    details: "把持の詳細",
    pads: "把持力",
    padHint: "左右のパッドが閉じる方向の力",
    travel: "圧縮量",
    flex: "たわみ",
    flexHint: "左右のパッド表面の下向き変位の平均",
    bow: "天板の反り",
    bowHint: "天板の前端と後端を結ぶ直線から中央までの距離",
    drop: "タブのずれ",
    dropHint: "パッドの接触面に対するタブの下向きの移動量",
    sensor: "センサー",
    sensorHint:
      "遅延10 ms、ノイズ、ドリフトを含む持ち上げ力の推定値。平滑化して荷重補償に使います。",
    prep: "作業台",
    share: "天板を支える上向きの力の分担",
    roll: "ロール",
    rollHint:
      "天板の前後軸に対するパッドのトルク。左を持ち上げる向きが正です。",
    sides: "左/右",
    sidesHint: "天板のタブ側から見た左右の支持力",
    pickup: "持ち上げ",
    landing: "載せ降ろし",
    lift: "持ち上げ力",
    liftHint: "両パッドが天板に加える鉛直方向の力",
    assist: "荷重補償",
    assistHint: "荷重を補うためにアームが加える鉛直方向の力",
    shelf: "炉内レール",
    rack: "ラック",
    newtons: "N",
    tilt: "傾き",
    error: "位置の誤差",
    door: "扉",
    sim: "シミュレーションのみ · 駆動と接触の設定値は推定です",
  },
});
type Text = typeof MESSAGES.en;
type Props = { scenario: Scenario; text: Text; close(): void };
type State = {
  status: Status;
  time: number;
  playing: boolean;
  slow: boolean;
  details: boolean;
  heatMap: boolean;
  view: Camera | null;
};
const views: readonly Camera[] = [
  "follow",
  "overview",
  "loader",
  "unloader",
  "latch",
  "mouth",
  "rack",
  "overhead",
];
const scenarios: readonly Scenario[] = [
  "exchange",
  "heavy-tray",
  "low-friction",
  "slipping-tray",
  "off-centre",
  "retry-pickup",
  "hot-tray",
  "hot-offset",
  "uneven-heat",
  "cycle-1",
  "cycle-12",
  "warped-tab",
  "bent-tab",
  "blocked-view",
  "missed-latch",
  "missed-pickup",
  "low-rack",
  "missing-rack",
  "wrist-conflict",
];

function damagedTab(scenario: Scenario) {
  return scenario === "warped-tab" || scenario === "bent-tab";
}

function cycled(scenario: Scenario) {
  return (
    scenario === "cycle-1" || scenario === "cycle-12" || damagedTab(scenario)
  );
}

function trialNote(text: Text, scenario: Scenario) {
  if (damagedTab(scenario)) return text.tabNote;
  return cycled(scenario) ? text.cycleNote : text.intro;
}

function option(text: Text, value: Scenario) {
  return { value, label: text.scenarios[value] };
}
export function OverheadExchange() {
  const text = useMessages(MESSAGES);
  const [scenario, choose] = React.useState<Scenario>("exchange");
  const [open, toggle] = React.useState(false);
  return (
    <>
      <RecipeAuthorForm
        text={{
          label: text.title,
          notes: [trialNote(text, scenario)],
          prepare: text.run,
        }}
        submit={start.bind(null, toggle)}
      >
        <RecipeChoice<Scenario>
          label={text.case}
          value={scenario}
          items={scenarios.map(option.bind(null, text))}
          choose={choose}
        />
      </RecipeAuthorForm>
      {open &&
        createPortal(
          <Viewer
            text={text}
            scenario={scenario}
            close={toggle.bind(null, false)}
          />,
          document.body,
        )}
    </>
  );
}
function start(
  toggle: (show: boolean) => void,
  event: React.FormEvent<HTMLFormElement>,
) {
  event.preventDefault();
  toggle(true);
}

function explanation(text: Text, reason: string) {
  switch (reason) {
    case "Collision: loader_wrist2_link__collision / unloader_wrist2_link__collision":
      return text.wristContact;
    case "Missed tray tab":
      return text.missedTray;
    case "Insufficient fresh tab observations":
      return text.cameraLost;
    case "Inconsistent tab observations":
      return text.cameraUncertain;
    case "Retry needs open jaws and a supported tray":
    case "Lost rail support during retry":
      return text.unsupportedRetry;
    case "Tray not supported at release":
      return text.unsupported;
    case "Grip force not established":
      return text.weakGrip;
    case "Gripper could not align with tray tab":
      return text.misaligned;
    case "Tray slip limit":
      return text.slip;
    case "Missed latch tab":
      return text.missedLatch;
    default:
      return reason;
  }
}

function transportAction(text: Text, playing: boolean, ended: boolean) {
  if (playing) return { label: text.pause, Icon: Pause };
  if (ended) return { label: text.replay, Icon: RotateCcw };
  return { label: text.play, Icon: Play };
}

function result(text: Text, status: Status): string {
  switch (status.kind) {
    case "starting":
      return text.starting;
    case "running":
      return text.running + " · " + Math.floor(status.fraction * 100) + "%";
    case "completed":
      return text.completed;
    case "failed":
      return text.failed + " · " + status.reason;
    case "stopped":
      return (
        text.stopped +
        " · " +
        status.seconds.toFixed(2) +
        " s · " +
        explanation(text, status.reason)
      );
    default:
      return assertNever(status);
  }
}

type Arm = "loader" | "unloader";
type Transfer = "pickup" | "landing";

function recoveryLabel(text: Text, recovery: Frame["recovery"]) {
  const kind = recovery.kind;
  switch (kind) {
    case "none":
      return null;
    case "opening":
      return text.opening;
    case "aligning":
    case "regripping":
    case "recovered":
      return [
        text[kind],
        `${text.correction} ${Math.hypot(...recovery.shiftMm).toFixed(2)} ${text.millimetres}`,
        `${recovery.samples} ${text.samples} · ${text.spread} ${recovery.spreadMm.toFixed(2)} ${text.millimetres}`,
      ].join(" · ");
    default:
      return assertNever(kind);
  }
}

function openingFrame(frame: Frame) {
  return frame.recovery.kind === "opening";
}

function tabContact(frame: Frame) {
  return Math.min(...frame.unloader.padForceN) >= 5;
}

function supportForce(arm: Frame[Arm]) {
  const [left, right] = arm.supportN;
  return left + right;
}

type Bend = Frame["unloader"]["bend"];

function bowMm([front, rear]: Bend) {
  return (95 / 2) * (Math.sin(front) - Math.sin(rear));
}

type Shape = Report["cycles"][number];

function edgeDrop(bend: number, twist: number) {
  return Math.sin(twist) * Math.cos(bend);
}

function twistMm({ bend, twist }: Shape) {
  return 400 * (edgeDrop(bend[0], twist[0]) - edgeDrop(bend[1], twist[1]));
}

function edgeHeights({ bend, twist }: Shape, x: -200 | 0 | 200) {
  return {
    front: -95 * Math.sin(bend[0]) - x * edgeDrop(bend[0], twist[0]),
    rear: 95 * Math.sin(bend[1]) - x * edgeDrop(bend[1], twist[1]),
  };
}

function profilePoints(shape: Shape, x: -200 | 0 | 200) {
  const scale = (210 / 300) * 150;
  const { front, rear } = edgeHeights(shape, x);
  return `0,${32 - scale * front} 66.5,32 143.5,32 210,${32 - scale * rear}`;
}

function ColdShape({ shape }: { shape: Shape }) {
  const scale = (70 / 400) * 800;
  const left = edgeHeights(shape, -200);
  const right = edgeHeights(shape, 200);
  const front = `4,${39 - scale * left.front} 74,${49 - scale * right.front}`;
  const rear = `100,${13 - scale * right.rear} 30,${3 - scale * left.rear}`;
  return (
    <g strokeWidth="1.15" strokeLinejoin="round">
      <path
        d="M4 39 74 49 100 13 30 3Z"
        fill="none"
        stroke="#98a4ab"
        strokeDasharray="3 2"
      />
      <g stroke="#644797">
        <polygon points={`${rear} 21.75,14.4 91.75,24.4`} fill="#c4b2e3" />
        <polygon
          points="21.75,14.4 91.75,24.4 82.25,37.6 12.25,27.6"
          fill="#ece7f6"
        />
        <polygon points={`${front} 82.25,37.6 12.25,27.6`} fill="#dacdf1" />
      </g>
    </g>
  );
}

function selectCycle(
  setCycle: (cycle: number) => void,
  event: React.ChangeEvent<HTMLInputElement>,
) {
  setCycle(event.currentTarget.valueAsNumber);
}

function ColdInspection({
  text,
  history,
}: {
  text: Text;
  history: Report["cycles"];
}) {
  const [cycle, setCycle] = React.useState(history.length);
  const initial: Shape = { bend: [0, 0], twist: [0, 0] };
  const samples = [initial, ...history];
  const shape = samples[cycle];
  if (!shape) return null;
  const points = [];
  const scale = 36 / Math.max(0.1, ...samples.map(twistMm).map(Math.abs));
  for (const [index, sample] of samples.entries()) {
    const x = 114 + (index / history.length) * 92;
    points.push(`${x},${46 - Math.abs(twistMm(sample)) * scale}`);
  }
  return (
    <div className="overhead-cycles" title={text.cycleNote}>
      <strong>{text.cold}</strong>
      <span>
        {text.count} {cycle} / {history.length}
      </span>
      <div>
        <svg viewBox="0 0 210 54" role="img" aria-label={text.coldChart}>
          <ColdShape shape={shape} />
          <path d="M114 46H206" stroke="#cbd6db" />
          <polyline
            points={points.join(" ")}
            stroke="#6a4ea2"
            strokeWidth="2"
            fill="none"
          />
          <circle
            cx={114 + (92 * cycle) / history.length}
            cy={46 - Math.abs(twistMm(shape)) * scale}
            r="3"
            fill="#6a4ea2"
          />
        </svg>
        <input
          aria-label={text.cycle}
          type="range"
          min={0}
          max={history.length}
          value={cycle}
          onChange={selectCycle.bind(null, setCycle)}
        />
      </div>
      <span>
        {text.bow}{" "}
        <b>
          {Math.abs(bowMm(shape.bend)).toFixed(3)} {text.millimetres}
        </b>
      </span>
      <span>
        {text.residual}{" "}
        <b>
          {Math.abs(twistMm(shape)).toFixed(3)} {text.millimetres}
        </b>
      </span>
    </div>
  );
}

function TrayProfile({
  text,
  thermal,
  shape,
  report,
  scene,
}: {
  text: Text;
  thermal: NonNullable<Frame["thermal"]>;
  shape: Shape;
  report: Report | null;
  scene: OverheadScene;
}) {
  const cells = [];
  for (const i of [0, 1, 2] as const) {
    const deck = thermal.deckC[i];
    const rim = thermal.rimC[i];
    cells.push(
      <div key={i}>
        <span>
          <i style={{ backgroundColor: scene.heatColor(deck) }} />
          {deck.toFixed(1)}
        </span>
        <span>
          <i style={{ backgroundColor: scene.heatColor(rim) }} />
          {rim.toFixed(1)}
        </span>
      </div>,
    );
  }
  return (
    <div className="overhead-temperature">
      <div className="overhead-zones">
        <div>
          <strong>{text.deck}</strong>
          <strong>{text.rim}</strong>
        </div>
        {cells}
      </div>
      <div className="overhead-profile">
        <div>
          <strong>{text.profile}</strong>
          <span>
            {text.rack} {thermal.rackC.toFixed(1)} °C
          </span>
        </div>
        <svg viewBox="0 0 210 64" role="img" aria-label={text.edges}>
          <title>{text.edges}</title>
          <path d="M0 32H210 M66.5 6V58 M143.5 6V58" stroke="#d8e1df" />
          <polyline
            points={profilePoints(shape, -200)}
            fill="none"
            stroke="#156b61"
            strokeWidth="2.5"
          />
          <polyline
            points={profilePoints(shape, 200)}
            fill="none"
            stroke="#3967af"
            strokeWidth="2"
          />
          <polyline
            points={profilePoints(
              { bend: thermal.freeBend, twist: thermal.freeTwist },
              0,
            )}
            fill="none"
            stroke="#bf591a"
            strokeWidth="2"
            strokeDasharray="4 3"
          />
        </svg>
        <div>
          <span title={text.bowHint}>
            {text.bow}{" "}
            <b>
              {Math.abs(bowMm(shape.bend)).toFixed(3)} {text.millimetres}
            </b>
          </span>
          <span title={text.twistHint}>
            {text.twist}{" "}
            <b>
              {Math.abs(twistMm(shape)).toFixed(3)} {text.millimetres}
            </b>
          </span>
          <span title={text.freeHint}>
            {text.freeBow}{" "}
            <b>
              {Math.abs(bowMm(thermal.freeBend)).toFixed(3)} {text.millimetres}
            </b>
          </span>
        </div>
      </div>
      {report && report.cycles.length > 0 && (
        <ColdInspection text={text} history={report.cycles} />
      )}
    </div>
  );
}

function degrees(radians: number) {
  return (Math.round((radians * 180000) / Math.PI) / 1000).toFixed(3) + "°";
}

function HeadAngle({ arm, text }: { arm: Frame[Arm]; text: Text }) {
  // Show the view from the tab. Positive roll raises the left jaw.
  const scale = (40 * 180) / Math.PI;
  return (
    <div className="overhead-angle">
      <div>
        {text.head} <b>{degrees(arm.trim)}</b>
      </div>
      <svg viewBox="0 0 148 68" aria-hidden="true">
        <path d="M6 34H142 M74 18V50" stroke="#b6c5c5" />
        <g transform={`rotate(${arm.trim * scale} 74 34)`} fill="#176f66">
          <rect x="21" y="32" width="106" height="4" rx="2" />
          <rect x="18" y="24" width="8" height="20" rx="2" />
          <rect x="122" y="24" width="8" height="20" rx="2" />
        </g>
        <path
          d="M9 34H139"
          stroke="#df8834"
          strokeWidth="2"
          strokeDasharray="5 4"
          transform={`rotate(${arm.trimTarget * scale} 74 34)`}
        />
        <circle
          cx="74"
          cy="34"
          r="4"
          stroke="#176f66"
          strokeWidth="2"
          fill="white"
        />
      </svg>
      <div>
        {text.target} <b>{degrees(arm.trimTarget)}</b>
      </div>
      <small>{text.angleScale}</small>
    </div>
  );
}

function ArmReadings({
  frame,
  side,
  text,
  inspect,
}: {
  frame: Frame;
  side: Arm;
  text: Text;
  inspect: ((side: Arm, transfer: Transfer) => void) | null;
}) {
  const arm = frame[side];
  const [left, right] = arm.compression;
  const gap = 76 - 1000 * (arm.jaws[0] + arm.jaws[1] - left - right);
  const flex = (-1000 * (arm.shear[0] + arm.shear[1])) / 2;
  const bow = Math.abs(bowMm(arm.bend));
  const source = side === "loader" ? text.prep : text.shelf;
  const destination = side === "loader" ? text.shelf : text.rack;
  return (
    <div className="overhead-arm">
      <div className="overhead-inspect">
        <strong>{text.cameras[side]}</strong>
        <span title={text.rollHint}>
          {text.roll}{" "}
          <b>{(Math.round(arm.rollTorqueNm * 100) / 100).toFixed(2)} N·m</b>
        </span>
        <button
          type="button"
          disabled={!inspect}
          onClick={inspect?.bind(null, side, "pickup")}
          aria-label={text.cameras[side] + " · " + text.pickup}
        >
          {text.pickup}
        </button>
        <button
          type="button"
          disabled={!inspect}
          onClick={inspect?.bind(null, side, "landing")}
          aria-label={text.cameras[side] + " · " + text.landing}
        >
          {text.landing}
        </button>
      </div>
      <div className="overhead-pad">
        <span>
          {text.gap}{" "}
          <b>
            {gap.toFixed(1)} {text.millimetres}
          </b>
        </span>
        <span title={text.padHint}>
          {text.pads}{" "}
          <b>
            {arm.padForceN[0].toFixed(0)} / {arm.padForceN[1].toFixed(0)}{" "}
            {text.newtons}
          </b>
        </span>
        <span>
          {text.travel}{" "}
          <b>
            {(1000 * Math.max(0, left)).toFixed(2)} /{" "}
            {(1000 * Math.max(0, right)).toFixed(2)} {text.millimetres}
          </b>
        </span>
        <span>
          {text.tilt} <b>{arm.tilt.toFixed(2)}°</b>
        </span>
        <span title={text.flexHint}>
          {text.flex}{" "}
          <b>
            {(Math.round(flex * 100) / 100).toFixed(2)} {text.millimetres}
          </b>
        </span>
        <span title={text.assistHint}>
          {text.assist}{" "}
          <b>
            {arm.assistN.toFixed(1)} {text.newtons}
          </b>
        </span>
        <span title={text.bowHint}>
          {text.bow}{" "}
          <b>
            {bow.toFixed(2)} {text.millimetres}
          </b>
        </span>
        <span title={text.twistHint}>
          {text.twist}{" "}
          <b>
            {Math.abs(twistMm(arm)).toFixed(3)} {text.millimetres}
          </b>
        </span>
        <span title={text.dropHint}>
          {text.drop}{" "}
          <b>
            {(Math.round(arm.tabDropMm * 100) / 100).toFixed(2)}{" "}
            {text.millimetres}
          </b>
        </span>
        <span title={text.sensorHint}>
          {text.sensor}{" "}
          <b>
            {arm.sensedLiftN.toFixed(1)} {text.newtons}
          </b>
        </span>
        <span>
          {text.head} <b>{degrees(arm.trim)}</b>
        </span>
        <span title={text.motorHint}>
          {text.motor}{" "}
          <b>{(Math.round(arm.trimTorqueNm * 100) / 100).toFixed(2)} N·m</b>
        </span>
      </div>
      <div className="overhead-share" title={text.share} aria-hidden="true">
        <i style={{ flexGrow: arm.sourceForceN }} />
        <i style={{ flexGrow: Math.max(0, arm.liftN) }} />
        <i style={{ flexGrow: supportForce(arm) }} />
      </div>
      <div className="overhead-forces">
        <span>
          {source}{" "}
          <b>
            {arm.sourceForceN.toFixed(1)} {text.newtons}
          </b>
        </span>
        <span title={text.liftHint}>
          {text.lift}{" "}
          <b>
            {(Math.round(arm.liftN * 10) / 10).toFixed(1)} {text.newtons}
          </b>
        </span>
        <span title={text.sidesHint}>
          {destination} {text.sides}{" "}
          <b>
            {arm.supportN[0].toFixed(1)} / {arm.supportN[1].toFixed(1)}{" "}
            {text.newtons}
          </b>
        </span>
      </div>
    </div>
  );
}

class Viewer extends React.Component<Props, State> {
  state: State = {
    status: { kind: "starting" },
    time: 0,
    playing: true,
    slow: false,
    details: false,
    heatMap: cycled(this.props.scenario) && !damagedTab(this.props.scenario),
    view:
      (this.props.scenario === "exchange" ||
        this.props.scenario === "heavy-tray" ||
        this.props.scenario === "low-friction" ||
        this.props.scenario === "slipping-tray" ||
        this.props.scenario === "retry-pickup" ||
        this.props.scenario === "hot-tray" ||
        this.props.scenario === "hot-offset" ||
        this.props.scenario === "uneven-heat" ||
        cycled(this.props.scenario) ||
        this.props.scenario === "blocked-view" ||
        this.props.scenario === "off-centre") &&
      !window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "follow"
        : "overview",
  };
  private dialog = React.createRef<HTMLDialogElement>();
  private container = React.createRef<HTMLDivElement>();
  private scene: OverheadScene | null = null;
  private frames: Frame[] = [];
  private abort: AbortController | null = null;
  private raf = 0;
  private timeout = 0;
  private last = 0;

  componentDidMount() {
    this.dialog.current?.showModal();
    window.addEventListener("resize", this.refit);
    const job = new AbortController();
    this.abort = job;
    this.timeout = window.setTimeout(this.expired, ENGINE_LIMIT_MS);
    void this.open(job);
  }
  componentWillUnmount() {
    window.removeEventListener("resize", this.refit);
    this.abort?.abort();
    window.clearTimeout(this.timeout);
    cancelAnimationFrame(this.raf);
    this.scene?.dispose();
    this.dialog.current?.close();
  }
  private async open(job: AbortController) {
    try {
      const { OverheadScene } = await import("./scene.mjs");
      if (job.signal.aborted || !this.container.current) return;
      this.scene = new OverheadScene(this.container.current, {
        scenario: this.props.scenario,
        hz: 100,
        frames: this.frames,
      });
      await this.scene.load();
      if (job.signal.aborted) return;
      this.scene.setHeatMap(this.state.heatMap);
      this.refit();
      await runExchange(
        this.props.scenario,
        job.signal,
        this.frames,
        this.receive,
      );
    } catch (error) {
      if (!job.signal.aborted)
        this.receive({
          kind: "failed",
          reason: errorMessage(error, this.props.text.failed),
        });
    } finally {
      if (this.abort === job) window.clearTimeout(this.timeout);
    }
  }
  private expired = () => {
    this.abort?.abort();
    this.receive({ kind: "failed", reason: this.props.text.timeout });
  };
  private receive = (status: Status) => {
    if (status.kind === "failed" || status.kind === "stopped") {
      this.pause();
      this.display(this.end());
    }
    if (this.state.status.kind === "starting" && status.kind === "running") {
      this.display(0);
    }
    this.setState({ status });
    if (
      this.frames.length &&
      this.state.playing &&
      !this.raf &&
      (status.kind === "completed" ||
        (status.kind === "running" && this.end() - this.state.time >= 1))
    ) {
      this.last = performance.now();
      this.raf = requestAnimationFrame(this.tick);
    }
  };
  private end() {
    return Math.max(0, this.frames.length - 1) / 100;
  }
  private display(time: number) {
    if (!this.frames.length) return;
    this.scene?.setFrame({ time });
    this.setState({ time });
  }
  private pause() {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.setState({ playing: false });
  }
  private tick = (now: number) => {
    const elapsed = Math.max(0, Math.min(100, now - this.last)) / 1000;
    const rate = this.state.slow ? 0.25 : 1;
    const time = Math.min(this.end(), this.state.time + elapsed * rate);
    this.last = now;
    this.display(time);
    this.raf = 0;
    if (time >= this.end() && this.state.status.kind !== "running") {
      this.pause();
      return;
    }
    if (time < this.end()) this.raf = requestAnimationFrame(this.tick);
  };
  private toggle = () => {
    if (this.state.playing) {
      this.pause();
      return;
    }
    if (this.state.time >= this.end()) this.display(0);
    this.setState({ playing: true });
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.tick);
  };
  private toggleSpeed = () => {
    this.setState({ slow: !this.state.slow });
  };
  private reviewFrom(time: number) {
    this.pause();
    this.display(Math.max(0, time));
    this.setState({ slow: true }, this.toggle);
  }
  private reviewStop = () => {
    if (damagedTab(this.props.scenario)) this.camera("unloader");
    this.reviewFrom(this.end() - 1);
  };
  private reviewGrip = () => {
    const first = this.frames.findIndex(
      damagedTab(this.props.scenario) ? tabContact : openingFrame,
    );
    if (first < 0) return;
    this.camera("unloader");
    this.reviewFrom(first / 100 - 0.25);
  };
  private toggleDetails = () => {
    this.setState({ details: !this.state.details }, this.refit);
  };
  private toggleHeatMap = () => {
    const heatMap = !this.state.heatMap;
    this.scene?.setHeatMap(heatMap);
    this.setState({ heatMap });
  };

  private seek = (event: React.ChangeEvent<HTMLInputElement>) => {
    this.pause();
    this.display(event.currentTarget.valueAsNumber);
  };
  private refit = () => {
    this.scene?.setCameraPreset(this.state.view);
  };
  private freeCamera = () => {
    if (this.state.view === null) return;
    this.scene?.setCameraPreset(null);
    this.setState({ view: null });
  };
  private camera = (view: Camera) => {
    this.scene?.setCameraPreset(view);
    this.setState({ view });
  };
  private inspect = (side: Arm, transfer: Transfer) => {
    let difference = Infinity;
    let sample = 0;
    for (const [index, frame] of this.frames.entries()) {
      const arm = frame[side];
      const surface =
        transfer === "pickup" ? arm.sourceForceN : supportForce(arm);
      if (arm.liftN < 2 || surface < 2) continue;
      const delta = Math.abs(arm.liftN - surface);
      if (delta < difference) {
        difference = delta;
        sample = index;
      }
    }
    if (!Number.isFinite(difference)) return;
    this.pause();
    this.display(sample / 100);
    this.camera(side);
    this.setState({ slow: true });
  };
  private viewButton = (view: Camera) => (
    <button
      type="button"
      key={view}
      aria-pressed={this.state.view === view}
      onClick={this.camera.bind(this, view)}
    >
      {this.props.text.cameras[view]}
    </button>
  );
  render() {
    const { text, scenario, close } = this.props;
    const { time, status, playing } = this.state;
    const frame = this.frames[Math.round(time * 100)];
    const report = status.kind === "completed" ? status.report : null;
    const retry =
      frame && status.kind !== "stopped" && recoveryLabel(text, frame.recovery);
    const canReview =
      report &&
      (damagedTab(scenario) ||
        this.frames.at(-1)?.recovery.kind === "recovered");
    const inspect = status.kind === "completed" ? this.inspect : null;
    const active = status.kind === "running" || status.kind === "starting";
    const ended = time >= this.end() && !active;
    const { label, Icon } = transportAction(text, playing, ended);
    return (
      <dialog
        className="overhead-view"
        ref={this.dialog}
        aria-label={text.title}
        onCancel={close}
      >
        <header>
          <div>
            <small>
              {scenario === "hot-tray" || scenario === "hot-offset"
                ? text.hotDimensions
                : text.equipment}
            </small>
            <h2>{text.scenarios[scenario]}</h2>
          </div>
          {frame && <nav>{views.map(this.viewButton)}</nav>}
          <button
            type="button"
            aria-label={active ? text.stop : text.close}
            title={active ? text.stop : text.close}
            onClick={close}
          >
            <X size={19} />
          </button>
        </header>
        <div className="overhead-stage">
          <div
            className="overhead-canvas"
            ref={this.container}
            onPointerDownCapture={this.freeCamera}
            onWheelCapture={this.freeCamera}
          />
          {frame &&
            (this.state.view === "loader" ||
              this.state.view === "unloader") && (
              <HeadAngle arm={frame[this.state.view]} text={text} />
            )}
          {frame?.thermal && (
            <div className="overhead-heat">
              <button
                type="button"
                onClick={this.toggleHeatMap}
                aria-pressed={this.state.heatMap}
              >
                {text.heatMap}
              </button>
              {this.state.heatMap && this.scene && (
                <>
                  <strong>{text.heatLabel}</strong>
                  <TrayProfile
                    text={text}
                    thermal={frame.thermal}
                    shape={frame.unloader}
                    report={report}
                    scene={this.scene}
                  />
                </>
              )}
            </div>
          )}
        </div>
        <footer>
          <div
            className="overhead-result"
            role="status"
            data-state={status.kind}
          >
            {result(text, status)}
          </div>
          {(retry || canReview) && (
            <div className="overhead-retry">
              {retry && <span>{retry}</span>}
              {canReview && (
                <button
                  type="button"
                  className="overhead-review"
                  onClick={this.reviewGrip}
                >
                  <RotateCcw size={14} />{" "}
                  {damagedTab(scenario)
                    ? text.reviewAlignment
                    : text.reviewRetry}
                </button>
              )}
            </div>
          )}
          {status.kind === "stopped" && this.end() > 0 && (
            <button
              type="button"
              className="overhead-review"
              onClick={this.reviewStop}
            >
              <RotateCcw size={14} /> {text.reviewStop}
            </button>
          )}
          {active && (
            <progress
              max={1}
              value={status.kind === "running" ? status.fraction : 0}
              aria-label={text.running}
            />
          )}
          {frame && (
            <div
              className="overhead-readings"
              data-expanded={this.state.details}
            >
              <button
                type="button"
                className="overhead-details"
                aria-expanded={this.state.details}
                onClick={this.toggleDetails}
              >
                {this.state.details ? "−" : "+"} {text.details}
              </button>
              <span>
                {text.door}{" "}
                <b>{Math.abs((frame.oven[0] * 180) / Math.PI).toFixed(1)}°</b>
              </span>
              {report && (
                <>
                  <span>
                    {text.clearance}{" "}
                    <b>
                      {report.minArmDistanceMm.toFixed(1)} {text.millimetres}
                    </b>
                  </span>
                  <span>
                    {text.error}{" "}
                    <b>
                      {report.loader.placementErrorMm.toFixed(2)} /{" "}
                      {report.unloader.placementErrorMm.toFixed(2)}{" "}
                      {text.millimetres}
                    </b>
                  </span>
                  <span title={text.peakHint}>
                    {text.peak}{" "}
                    <b>
                      {report.loader.peakSupportN.toFixed(1)} /{" "}
                      {report.unloader.peakSupportN.toFixed(1)} {text.newtons}
                    </b>
                  </span>
                </>
              )}
              <div className="overhead-grips">
                <ArmReadings
                  frame={frame}
                  side="loader"
                  text={text}
                  inspect={inspect}
                />
                <ArmReadings
                  frame={frame}
                  side="unloader"
                  text={text}
                  inspect={inspect}
                />
              </div>
            </div>
          )}
          {this.end() > 0 && (
            <div className="overhead-playback">
              <button type="button" onClick={this.toggle} aria-label={label}>
                <Icon size={17} /> {label}
              </button>
              <button
                type="button"
                className="overhead-slow"
                aria-pressed={this.state.slow}
                aria-label={text.slow}
                title={text.slow}
                onClick={this.toggleSpeed}
              >
                ¼×
              </button>
              <input
                type="range"
                min={0}
                max={this.end()}
                step={0.01}
                value={time}
                onChange={this.seek}
                aria-label={text.seek}
              />
              <output>
                {time.toFixed(1)} / {this.end().toFixed(1)} s
              </output>
            </div>
          )}
          <small>{text.sim}</small>
        </footer>
      </dialog>
    );
  }
}
