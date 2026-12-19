import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";

/*
 * The text of the floor plan, its overview, its navigation and its edit
 * history (Plan 101). The plan builds its DOM itself, so it reads the
 * Portal's language with `floorPlanText()` where it writes a text.
 */
const FLOOR_PLAN_MESSAGES = defineMessages({
  en: {
    floorPlan: "Floor plan",
    threeD: "3D view",
    spatialViews: "Spatial views",
    resize: "Resize floor plan",
    overview: "Floor plan overview",
    open: "Open floor plan",
    minimize: "Minimize floor plan",
    hideOverview: "Hide overview",
    hideOverviewLabel: "Hide floor plan overview",
    navigation: "Floor plan view",
    zoomIn: "Zoom in",
    zoomInTitle: "Zoom in (+)",
    zoomOut: "Zoom out",
    zoomOutTitle: "Zoom out (−)",
    fitRoom: "Fit room",
    fitRoomTitle: "Show the whole room (0)",
    fitSelection: "Fit selection",
    fitSelectionTitle: "Zoom to the selection (F)",
    mapHelp:
      "Drag to pan. Scroll or pinch to zoom. Plus and minus zoom, arrow keys pan, 0 fits the room and F fits the selection.",
    focusSelection: "Focus selection",
    rotate: "Rotate 90° (R)",
    rotateTitle: "Rotate selected appliance 90° (R or double-click)",
    measurements: "Measurements",
    measurementsTitle: "Toggle wall, cabinet & bench line measurements (M)",
    rotatePress: (name: string | null) =>
      name === null
        ? "Rotate selected appliance 90° (press R or double-click)"
        : `Rotate ${name} 90° (press R or double-click)`,
    wholeScene: "Whole scene",
    legend: {
      selected: "Selected",
      blocked: "Blocked",
      unchecked: "Unchecked",
      envelope: "Check envelope",
    },
    selectionAndFit: "Selection and fit",
    layoutAndFit: "Layout and fit",
    equipmentPlan: "Equipment floor plan",
    rearWall: "Rear wall",
    rotateKnobTitle: "Drag around circle to rotate (or click to rotate 90°)",
    rotateHandle: "Rotate handle",
    rotateKnob: (name: string, degrees: number) =>
      `Drag circular ring to rotate ${name} (${degrees}°) · Click for +90°`,
    iceBin: "Ice machine bin",
    iceMaker: (model: string) => `Ice machine · ${model}`,
    waterHookup: (fixture: string) => `${fixture} · Water & drain hookup`,
    assumedRoom: (width: number, depth: number) =>
      `Assumed room: ${width} by ${depth} metres. Rear wall modeled; remaining wall positions and openings unspecified.`,
    noRoom: "There is not enough room. The appliance position stays unchanged.",
    doorEnvelope: "Door opening envelope · 0–110°",
    roomLimit: (name: string, width: number, depth: number) =>
      `Room limit: ${name} extends beyond the ${width} × ${depth} m floor. Verify the room dimensions.`,
    wallOverlap: (name: string) =>
      `Room constraint: ${name}'s envelope overlaps the modeled rear wall. Verify wall position and solid geometry.`,
    blocked: (first: string, second: string) =>
      `Blocked: ${first} intersects ${second} (modeled geometry).`,
    unchecked: (first: string, second: string) =>
      `Unchecked: ${first} and ${second} have overlapping check envelopes.`,
    doorSweep: (name: string, door: string) =>
      `Blocked: ${name} obstructs the swing arc of ${door}.`,
    utilityReach: (name: string, metres: string, sink: string, max: string) =>
      `Utility reach: ${name} is ${metres} m from ${sink} (> ${max} m hose/drain run).`,
    inspectRecorded: (seconds: string) =>
      `Inspect recorded failure at ${seconds} s`,
    inspectBoth: "Inspect both objects in 3D",
    conflicts: (count: number) =>
      `${count} fit ${count === 1 ? "conflict" : "conflicts"} · Select to inspect`,
    noConflicts: "No confirmed conflicts · Checks limited",
    marker: (name: string, context: boolean, blocked: boolean) =>
      `${name}${context ? " · Bakery context" : ""}${blocked ? ": blocked" : ""}`,
    dimension: (width: string, depth: string, height: string) =>
      `${width} × ${depth} m envelope · ${height} m high`,
    selectHint: "Select equipment in either view to see model dimensions.",
    sceneContext: (name: string) => `${name}\nBakery context`,
    hingeUnavailable:
      "Door opening unchecked: verified hinge geometry could not be loaded.",
    destinationObstruction: "Destination obstruction",
    robotBase: "Robot base",
    cameras: {
      task: "Selected task",
      top: "Top view",
      operator: "Operator height · 1.6 m",
    },
    history: {
      plan: (name: string) => `Floor plan: ${name}`,
      reset: "Reset appliance layout",
      move: (name: string) => `Move ${name}`,
      rotate: (name: string) => `Rotate ${name}`,
      open: (kind: "door" | "window") => `Open ${kind}`,
      close: (kind: "door" | "window") => `Close ${kind}`,
    },
  },
  ja: {
    floorPlan: "間取り図",
    threeD: "3D表示",
    spatialViews: "表示の切り替え",
    resize: "間取り図の幅を変える",
    overview: "間取り図の全体",
    open: "間取り図を開く",
    minimize: "間取り図を小さくする",
    hideOverview: "全体図を隠す",
    hideOverviewLabel: "間取り図の全体図を隠す",
    navigation: "間取り図の表示",
    zoomIn: "拡大",
    zoomInTitle: "拡大（+）",
    zoomOut: "縮小",
    zoomOutTitle: "縮小（−）",
    fitRoom: "部屋全体",
    fitRoomTitle: "部屋全体を表示（0）",
    fitSelection: "選択範囲",
    fitSelectionTitle: "選択範囲を拡大（F）",
    mapHelp:
      "ドラッグで移動、スクロールかピンチで拡大と縮小をします。+と−で拡大と縮小、矢印キーで移動、0で部屋全体、Fで選択範囲を表示します。",
    focusSelection: "選択に合わせる",
    rotate: "90°回転（R）",
    rotateTitle: "選んだ機器を90°回転（Rキーかダブルクリック）",
    measurements: "寸法線",
    measurementsTitle: "壁・キャビネット・作業台の寸法線を表示（M）",
    rotatePress: (name) =>
      name === null
        ? "選んだ機器を90°回転（Rキーかダブルクリック）"
        : `${name}を90°回転（Rキーかダブルクリック）`,
    wholeScene: "シーン全体",
    legend: {
      selected: "選択中",
      blocked: "干渉",
      unchecked: "未確認",
      envelope: "確認範囲",
    },
    selectionAndFit: "選択と配置の確認",
    layoutAndFit: "配置と確認",
    equipmentPlan: "設備の間取り図",
    rearWall: "奥の壁",
    rotateKnobTitle: "円に沿ってドラッグして回転（クリックで90°回転）",
    rotateHandle: "回転ハンドル",
    rotateKnob: (name, degrees) =>
      `円をドラッグして${name}を回転（${degrees}°）・クリックで+90°`,
    iceBin: "製氷機の貯氷庫",
    iceMaker: (model) => `製氷機 · ${model}`,
    waterHookup: (fixture) => `${fixture} · 給排水の接続`,
    assumedRoom: (width, depth) =>
      `想定の部屋: 幅${width} m、奥行${depth} m。奥の壁はモデルにあります。ほかの壁の位置と開口部は決まっていません。`,
    noRoom: "場所が足りません。機器の位置は変わりません。",
    doorEnvelope: "ドアの開閉範囲 · 0–110°",
    roomLimit: (name, width, depth) =>
      `部屋の制限: ${name}が${width} × ${depth} mの床からはみ出しています。部屋の寸法を確認してください。`,
    wallOverlap: (name) =>
      `部屋の制約: ${name}の確認範囲が奥の壁と重なっています。壁の位置と形状を確認してください。`,
    blocked: (first, second) =>
      `干渉: ${first}と${second}がぶつかっています（モデルの形状）。`,
    unchecked: (first, second) =>
      `未確認: ${first}と${second}の確認範囲が重なっています。`,
    doorSweep: (name, door) =>
      `干渉: ${name}が${door}の開閉範囲をふさいでいます。`,
    utilityReach: (name, metres, sink, max) =>
      `配管の距離: ${name}は${sink}から${metres} mです（ホースと排水の上限は${max} m）。`,
    inspectRecorded: (seconds) => `${seconds}秒の記録された失敗を確認`,
    inspectBoth: "両方を3Dで確認",
    conflicts: (count) => `配置の干渉${count}件 · 選んで確認`,
    noConflicts: "確定した干渉はありません · 確認は一部のみ",
    marker: (name, context, blocked) =>
      `${name}${context ? " · ベーカリーの背景" : ""}${blocked ? ": 干渉" : ""}`,
    dimension: (width, depth, height) =>
      `確認範囲 ${width} × ${depth} m · 高さ${height} m`,
    selectHint: "どちらかの表示で設備を選ぶと、モデルの寸法を表示します。",
    sceneContext: (name) => `${name}\nベーカリーの背景`,
    hingeUnavailable:
      "扉の開閉は未確認です。確認済みの蝶番の形状を読み込めませんでした。",
    destinationObstruction: "置き先の障害物",
    robotBase: "ロボットの土台",
    cameras: {
      task: "選択中の作業",
      top: "真上",
      operator: "作業者の目の高さ · 1.6 m",
    },
    history: {
      plan: (name) => `間取り図: ${name}`,
      reset: "機器の配置をリセット",
      move: (name) => `${name}を移動`,
      rotate: (name) => `${name}を回転`,
      open: (kind) => (kind === "door" ? "ドアを開ける" : "窓を開ける"),
      close: (kind) => (kind === "door" ? "ドアを閉める" : "窓を閉める"),
    },
  },
});

/** The floor plan's text in the Portal's language. */
export function floorPlanText(): (typeof FLOOR_PLAN_MESSAGES)["en"] {
  return FLOOR_PLAN_MESSAGES[portalLanguage()];
}
