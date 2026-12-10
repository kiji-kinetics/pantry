import React from "react";
import { ActionMenu, Button } from "@kiji-kinetics/ui/index";
import { Select } from "@kiji-kinetics/ui/select";
import { defineMessages } from "@kiji-kinetics/std/language";
import { useMessages } from "@kiji-kinetics/ui/language";
import {
  applyStepType,
  computeWorkflowDagMetrics,
  makeNextStepKey,
  stepTypeFromStep,
  wouldStepPrerequisiteCycle,
  type DraftStepRow,
  type StepTypePreset,
} from "./custom-scenario-builder";

const MESSAGES = defineMessages({
  en: {
    summary: (
      steps: number,
      totalMin: number,
      handsOnMin: number,
      timerMin: number,
    ) =>
      `${steps} ${steps === 1 ? "step" : "steps"} · ~${totalMin} min path (${handsOnMin} min hands-on · ${timerMin} min oven/rest)`,
    legendHandsOn: "Hands-on",
    legendTimer: "Oven / Rest",
    legendCheck: "Quality check",
    dagHint: "Click any node or row to edit",
    dagAriaLabel: (product: string) => `Workflow steps diagram for ${product}`,
    badgeParallel: "parallel",
    badgeWaitsFor: (count: number) => `waits for ${count}`,
    stepNameLabel: "Step name",
    minutesLabel: "Minutes",
    stationLabel: "Station",
    moreOptions: "More options",
    fewerOptions: "Fewer options",
    stepActionsLabel: (name: string) => `Actions for ${name}`,
    moveUp: "Move up",
    moveDown: "Move down",
    removeStep: "Remove step",
    stepTypeLabel: "Step type",
    assignedToLabel: "Assigned to",
    anyoneAvailable: "Anyone available",
    unattendedNote: "No worker needed (timer or check step)",
    startsAfterLabel: "Starts after",
    startsAfterHint:
      "Leave empty to start at the beginning, or pick 2+ steps to wait for parallel branches.",
    cycleBlockedTitle: "Cannot select because it would create a circular loop",
    addStep: "+ Add step",
    footerHint: "Parallel branches & staff live under More options",
    newStepDefaultLabel: (num: number) => `New step ${num}`,
    minShort: (minutes: number) => `${minutes} min`,
  },
  ja: {
    summary: (
      steps: number,
      totalMin: number,
      handsOnMin: number,
      timerMin: number,
    ) =>
      `${steps}工程 ・ 最長約${totalMin}分（作業 ${handsOnMin}分 ・ 焼成/待機 ${timerMin}分）`,
    legendHandsOn: "手作業",
    legendTimer: "オーブン / 待機",
    legendCheck: "品質チェック",
    dagHint: "ノードまたは行をクリックして編集",
    dagAriaLabel: (product: string) => `${product}の工程フロー図`,
    badgeParallel: "並列",
    badgeWaitsFor: (count: number) => `${count}工程待ち`,
    stepNameLabel: "工程名",
    minutesLabel: "時間（分）",
    stationLabel: "機器・場所",
    moreOptions: "詳細設定",
    fewerOptions: "詳細を閉じる",
    stepActionsLabel: (name: string) => `${name}の操作`,
    moveUp: "上へ移動",
    moveDown: "下へ移動",
    removeStep: "工程を削除",
    stepTypeLabel: "工程タイプ",
    assignedToLabel: "担当スタッフ",
    anyoneAvailable: "空いているスタッフ",
    unattendedNote: "スタッフ割り当て不要（待機・チェック工程）",
    startsAfterLabel: "開始条件（先行工程）",
    startsAfterHint:
      "未選択なら最初から開始します。2つ以上選ぶと並列分岐の合流になります。",
    cycleBlockedTitle: "循環依存になるため選択できません",
    addStep: "+ 工程を追加",
    footerHint: "並列分岐や担当スタッフは「詳細設定」から調整できます",
    newStepDefaultLabel: (num: number) => `新しい工程 ${num}`,
    minShort: (minutes: number) => `${minutes}分`,
  },
});

const STEP_TYPE_ORDER: readonly StepTypePreset[] = [
  "hands_on",
  "timer",
  "check",
];

const ANYONE_VALUE = "__anyone__";

export type ScenarioWorkflowDagEditorProps = Readonly<{
  workflowKey: string;
  productName: string;
  steps: readonly DraftStepRow[];
  equipmentItems: readonly Readonly<{ value: string; label: string }>[];
  staffItems: readonly Readonly<{ value: string; label: string }>[];
  defaultStationId: string;
  onChange(nextSteps: readonly DraftStepRow[]): void;
}>;

type NodePosition = Readonly<{
  step: DraftStepRow;
  x: number;
  y: number;
  w: number;
  h: number;
}>;

const NODE_W = 114;
const NODE_H = 38;
const COL_GAP = 26;
const ROW_GAP = 10;
const PAD_X = 8;
const PAD_Y = 8;

function dotCssVar(preset: StepTypePreset): string {
  if (preset === "timer") return "var(--scenario-dag-timer)";
  if (preset === "check") return "var(--scenario-dag-check)";
  return "var(--scenario-dag-work)";
}

function truncateText(value: string, maxChars: number): string {
  return value.length > maxChars ? `${value.slice(0, maxChars - 1)}…` : value;
}

export function ScenarioWorkflowDagEditor(
  props: ScenarioWorkflowDagEditorProps,
): React.ReactNode {
  const text = useMessages(MESSAGES);
  const [openStepKey, setOpenStepKey] = React.useState<string | null>(null);
  const [openMoreKey, setOpenMoreKey] = React.useState<string | null>(null);

  const metrics = React.useMemo(
    () => computeWorkflowDagMetrics(props.steps),
    [props.steps],
  );

  // Count how many steps share each prerequisite so we can show a quiet "parallel" badge.
  const childCountByParent = React.useMemo(() => {
    const counts = new Map<string, number>();
    for (const step of props.steps) {
      for (const prereq of step.prerequisites) {
        counts.set(prereq, (counts.get(prereq) ?? 0) + 1);
      }
    }
    return counts;
  }, [props.steps]);

  const stationLabelById = React.useMemo(() => {
    const map = new Map<string, string>();
    for (const item of props.equipmentItems) {
      map.set(item.value, item.label);
    }
    return map;
  }, [props.equipmentItems]);

  const assignedItems = React.useMemo(
    () => [
      { value: ANYONE_VALUE, label: text.anyoneAvailable },
      ...props.staffItems,
    ],
    [props.staffItems, text.anyoneAvailable],
  );

  // Lay out compact horizontal SVG DAG grouped by topological depth.
  const dagLayout = React.useMemo(() => {
    const columns = new Map<number, DraftStepRow[]>();
    for (const step of props.steps) {
      const col = metrics.depthByKey.get(step.stepKey) ?? 0;
      const list = columns.get(col) ?? [];
      list.push(step);
      columns.set(col, list);
    }
    const maxCol = Math.max(0, ...columns.keys());
    const maxRows = Math.max(
      1,
      ...[...columns.values()].map((list) => list.length),
    );
    const width = Math.max(
      300,
      PAD_X * 2 + (maxCol + 1) * NODE_W + maxCol * COL_GAP,
    );
    const height = PAD_Y * 2 + maxRows * NODE_H + (maxRows - 1) * ROW_GAP;

    const positions = new Map<string, NodePosition>();
    for (const [col, list] of columns.entries()) {
      const colHeight = list.length * NODE_H + (list.length - 1) * ROW_GAP;
      const startY = (height - colHeight) / 2;
      list.forEach((step, rowIdx) => {
        positions.set(step.stepKey, {
          step,
          x: PAD_X + col * (NODE_W + COL_GAP),
          y: startY + rowIdx * (NODE_H + ROW_GAP),
          w: NODE_W,
          h: NODE_H,
        });
      });
    }
    return { width, height, positions };
  }, [metrics.depthByKey, props.steps]);

  const toggleStep = React.useCallback((stepKey: string) => {
    setOpenStepKey((current) => {
      if (current === stepKey) {
        setOpenMoreKey(null);
        return null;
      }
      setOpenMoreKey(null);
      return stepKey;
    });
  }, []);

  const updateStep = React.useCallback(
    (stepKey: string, updater: (step: DraftStepRow) => DraftStepRow) => {
      props.onChange(
        props.steps.map((s) => (s.stepKey === stepKey ? updater(s) : s)),
      );
    },
    [props],
  );

  const moveStep = React.useCallback(
    (stepKey: string, delta: -1 | 1) => {
      const index = props.steps.findIndex((s) => s.stepKey === stepKey);
      const target = index + delta;
      if (index < 0 || target < 0 || target >= props.steps.length) return;
      const next = [...props.steps];
      const moved = next[index]!;
      next[index] = next[target]!;
      next[target] = moved;
      props.onChange(next);
    },
    [props],
  );

  const removeStep = React.useCallback(
    (stepKey: string) => {
      if (props.steps.length <= 1) return;
      const removed = props.steps.find((s) => s.stepKey === stepKey);
      const fallbackParents = removed?.prerequisites ?? [];
      const next = props.steps
        .filter((s) => s.stepKey !== stepKey)
        .map((s) => {
          if (!s.prerequisites.includes(stepKey)) return s;
          const patched = [
            ...new Set([
              ...s.prerequisites.filter((p) => p !== stepKey),
              ...fallbackParents.filter((p) => p !== s.stepKey),
            ]),
          ];
          return { ...s, prerequisites: patched };
        });
      if (openStepKey === stepKey) {
        setOpenStepKey(null);
        setOpenMoreKey(null);
      }
      props.onChange(next);
    },
    [openStepKey, props],
  );

  const handleAddStep = React.useCallback(() => {
    if (props.steps.length >= 48) return;
    const label = text.newStepDefaultLabel(props.steps.length + 1);
    const stepKey = makeNextStepKey(props.steps, label);
    const lastStep = props.steps[props.steps.length - 1];
    const nextStep: DraftStepRow = {
      stepKey,
      label,
      kind: "work",
      semanticRole: "prep",
      minutes: 10,
      stationId: props.defaultStationId,
      workerIds: [],
      prerequisites: lastStep !== undefined ? [lastStep.stepKey] : [],
    };
    props.onChange([...props.steps, nextStep]);
    setOpenStepKey(stepKey);
    setOpenMoreKey(null);
  }, [props, text]);

  const typeLabel = (preset: StepTypePreset): string => {
    if (preset === "timer") return text.legendTimer;
    if (preset === "check") return text.legendCheck;
    return text.legendHandsOn;
  };

  return (
    <div className="scenario-dag-editor">
      <p className="scenario-dag-summary">
        {text.summary(
          props.steps.length,
          metrics.criticalPathMinutes,
          metrics.handsOnMinutes,
          metrics.timerMinutes,
        )}
      </p>

      {/* Compact, quiet SVG Mini-DAG Strip */}
      <div className="scenario-dag-strip">
        <div className="scenario-dag-scroll">
          <svg
            className="scenario-dag-svg"
            width={dagLayout.width}
            height={dagLayout.height}
            viewBox={`0 0 ${dagLayout.width} ${dagLayout.height}`}
            role="img"
            aria-label={text.dagAriaLabel(props.productName)}
          >
            {/* Directed curved edges */}
            {props.steps.map((step) => {
              const target = dagLayout.positions.get(step.stepKey);
              if (target === undefined) return null;
              return step.prerequisites.map((parentKey) => {
                const source = dagLayout.positions.get(parentKey);
                if (source === undefined) return null;
                const x1 = source.x + source.w;
                const y1 = source.y + source.h / 2;
                const x2 = target.x;
                const y2 = target.y + target.h / 2;
                const midX = (x1 + x2) / 2;
                const active =
                  openStepKey === step.stepKey || openStepKey === parentKey;
                return (
                  <path
                    key={`${parentKey}->${step.stepKey}`}
                    className={
                      active
                        ? "scenario-dag-edge scenario-dag-edge-active"
                        : "scenario-dag-edge"
                    }
                    d={`M ${x1} ${y1} C ${midX} ${y1}, ${midX} ${y2}, ${x2} ${y2}`}
                    fill="none"
                  />
                );
              });
            })}

            {/* Clickable step nodes */}
            {props.steps.map((step) => {
              const pos = dagLayout.positions.get(step.stepKey);
              if (pos === undefined) return null;
              const isSelected = openStepKey === step.stepKey;
              const preset = stepTypeFromStep(step);
              return (
                <g
                  key={step.stepKey}
                  className={
                    isSelected
                      ? "scenario-dag-node scenario-dag-node-selected"
                      : "scenario-dag-node"
                  }
                  role="button"
                  tabIndex={0}
                  aria-pressed={isSelected}
                  aria-label={`${step.label}, ${text.minShort(step.minutes)}`}
                  onClick={() => toggleStep(step.stepKey)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      toggleStep(step.stepKey);
                    }
                  }}
                >
                  <rect
                    x={pos.x}
                    y={pos.y}
                    width={pos.w}
                    height={pos.h}
                    rx={8}
                    ry={8}
                    className="scenario-dag-node-rect"
                  />
                  <circle
                    cx={pos.x + 11}
                    cy={pos.y + 13}
                    r={3.5}
                    style={{ fill: dotCssVar(preset) }}
                  />
                  <text
                    x={pos.x + 19}
                    y={pos.y + 16}
                    className="scenario-dag-node-title"
                  >
                    {truncateText(step.label, 14)}
                  </text>
                  <text
                    x={pos.x + 11}
                    y={pos.y + 30}
                    className="scenario-dag-node-meta"
                  >
                    {text.minShort(step.minutes)}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
        <div className="scenario-dag-legend">
          <div className="scenario-dag-legend-items">
            {STEP_TYPE_ORDER.map((preset) => (
              <span key={preset} className="scenario-dag-legend-item">
                <span
                  className="scenario-dag-dot"
                  style={{ backgroundColor: dotCssVar(preset) }}
                  aria-hidden="true"
                />
                {typeLabel(preset)}
              </span>
            ))}
          </div>
          <span>{text.dagHint}</span>
        </div>
      </div>

      {/* Layer 1: Calm collapsed rows -> Layer 2: 3 basics -> Layer 3: More options */}
      <div className="scenario-step-list">
        {props.steps.map((step, index) => {
          const isOpen = openStepKey === step.stepKey;
          const isMoreOpen = isOpen && openMoreKey === step.stepKey;
          const preset = stepTypeFromStep(step);
          const isParallel = step.prerequisites.some(
            (parentKey) => (childCountByParent.get(parentKey) ?? 0) > 1,
          );
          const isMultiParent = step.prerequisites.length > 1;
          const stationName =
            stationLabelById.get(step.stationId) ?? step.stationId;
          const assignedValue =
            step.kind === "work" && step.workerIds.length > 0
              ? (step.workerIds[0] ?? ANYONE_VALUE)
              : ANYONE_VALUE;

          return (
            <div
              key={step.stepKey}
              className={
                isOpen
                  ? "scenario-step-item scenario-step-item-open"
                  : "scenario-step-item"
              }
            >
              <button
                type="button"
                className="scenario-step-row"
                aria-expanded={isOpen}
                onClick={() => toggleStep(step.stepKey)}
              >
                <span className="scenario-step-row-main">
                  <span
                    className="scenario-dag-dot"
                    style={{ backgroundColor: dotCssVar(preset) }}
                    aria-hidden="true"
                  />
                  <span className="scenario-step-row-name">{step.label}</span>
                  {isParallel && (
                    <span className="scenario-step-tag">
                      {text.badgeParallel}
                    </span>
                  )}
                  {isMultiParent && (
                    <span className="scenario-step-tag">
                      {text.badgeWaitsFor(step.prerequisites.length)}
                    </span>
                  )}
                </span>
                <span className="scenario-step-row-meta">
                  <span>
                    {text.minShort(step.minutes)} · {stationName}
                  </span>
                  <span className="scenario-step-chevron" aria-hidden="true">
                    {isOpen ? "▾" : "▸"}
                  </span>
                </span>
              </button>

              {isOpen && (
                <div className="scenario-step-editor">
                  {/* Layer 2: Only the 3 basics */}
                  <div className="scenario-step-basics-grid">
                    <div className="custom-scenario-field">
                      <label
                        htmlFor={`step-name-${props.workflowKey}-${step.stepKey}`}
                      >
                        {text.stepNameLabel}
                      </label>
                      <input
                        id={`step-name-${props.workflowKey}-${step.stepKey}`}
                        type="text"
                        maxLength={120}
                        value={step.label}
                        onChange={(event) => {
                          const value = event.currentTarget.value;
                          updateStep(step.stepKey, (curr) => ({
                            ...curr,
                            label: value,
                          }));
                        }}
                      />
                    </div>
                    <div className="custom-scenario-field">
                      <label
                        htmlFor={`step-min-${props.workflowKey}-${step.stepKey}`}
                      >
                        {text.minutesLabel}
                      </label>
                      <input
                        id={`step-min-${props.workflowKey}-${step.stepKey}`}
                        type="number"
                        min={1}
                        max={1440}
                        value={step.minutes}
                        onChange={(event) => {
                          const num = Number(event.currentTarget.value);
                          if (Number.isFinite(num) && num >= 1 && num <= 1440) {
                            const rounded = Math.round(num);
                            updateStep(step.stepKey, (curr) => ({
                              ...curr,
                              minutes: rounded,
                            }));
                          }
                        }}
                      />
                    </div>
                    <div className="custom-scenario-field">
                      <label
                        htmlFor={`step-station-${props.workflowKey}-${step.stepKey}`}
                      >
                        {text.stationLabel}
                      </label>
                      <Select.Root
                        items={props.equipmentItems}
                        value={step.stationId}
                        onValueChange={(value) => {
                          if (value !== null) {
                            updateStep(step.stepKey, (curr) => ({
                              ...curr,
                              stationId: value,
                            }));
                          }
                        }}
                      >
                        <Select.Trigger
                          id={`step-station-${props.workflowKey}-${step.stepKey}`}
                          aria-label={text.stationLabel}
                        >
                          <Select.Value />
                        </Select.Trigger>
                        <Select.ItemsPopup items={props.equipmentItems} />
                      </Select.Root>
                    </div>
                  </div>

                  {/* Layer 2 footer: More options toggle + step ActionMenu */}
                  <div className="scenario-step-editor-bar">
                    <button
                      type="button"
                      className="scenario-step-more-toggle"
                      aria-expanded={isMoreOpen}
                      onClick={() =>
                        setOpenMoreKey((curr) =>
                          curr === step.stepKey ? null : step.stepKey,
                        )
                      }
                    >
                      {isMoreOpen
                        ? `▾ ${text.fewerOptions}`
                        : `▸ ${text.moreOptions}`}
                    </button>

                    <ActionMenu
                      label={text.stepActionsLabel(step.label)}
                      align="end"
                      trigger={
                        <Button
                          type="button"
                          variant="secondary"
                          aria-label={text.stepActionsLabel(step.label)}
                        >
                          ⋯
                        </Button>
                      }
                      sections={[
                        {
                          id: "order",
                          items: [
                            {
                              id: "up",
                              label: text.moveUp,
                              disabled: index === 0,
                              onSelect: () => moveStep(step.stepKey, -1),
                            },
                            {
                              id: "down",
                              label: text.moveDown,
                              disabled: index === props.steps.length - 1,
                              onSelect: () => moveStep(step.stepKey, 1),
                            },
                          ],
                        },
                        {
                          id: "danger",
                          items: [
                            {
                              id: "remove",
                              label: text.removeStep,
                              tone: "danger",
                              disabled: props.steps.length <= 1,
                              onSelect: () => removeStep(step.stepKey),
                            },
                          ],
                        },
                      ]}
                    />
                  </div>

                  {/* Layer 3: Step type, Assigned staff, & cycle-safe Starts after chips */}
                  {isMoreOpen && (
                    <div className="scenario-step-advanced">
                      <div className="custom-scenario-grid">
                        <div className="custom-scenario-field">
                          <span className="scenario-step-field-label">
                            {text.stepTypeLabel}
                          </span>
                          <div className="scenario-step-type-group">
                            {STEP_TYPE_ORDER.map((option) => {
                              const active = preset === option;
                              return (
                                <button
                                  key={option}
                                  type="button"
                                  className={
                                    active
                                      ? "scenario-chip scenario-chip-active"
                                      : "scenario-chip"
                                  }
                                  aria-pressed={active}
                                  onClick={() =>
                                    updateStep(step.stepKey, (curr) =>
                                      applyStepType(curr, option),
                                    )
                                  }
                                >
                                  <span
                                    className="scenario-dag-dot"
                                    style={{
                                      backgroundColor: dotCssVar(option),
                                    }}
                                    aria-hidden="true"
                                  />
                                  {typeLabel(option)}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div className="custom-scenario-field">
                          <label
                            htmlFor={`step-worker-${props.workflowKey}-${step.stepKey}`}
                          >
                            {text.assignedToLabel}
                          </label>
                          {step.kind === "work" ? (
                            <Select.Root
                              items={assignedItems}
                              value={assignedValue}
                              onValueChange={(value) => {
                                if (value === null) return;
                                updateStep(step.stepKey, (curr) => ({
                                  ...curr,
                                  workerIds:
                                    value === ANYONE_VALUE ? [] : [value],
                                }));
                              }}
                            >
                              <Select.Trigger
                                id={`step-worker-${props.workflowKey}-${step.stepKey}`}
                                aria-label={text.assignedToLabel}
                              >
                                <Select.Value />
                              </Select.Trigger>
                              <Select.ItemsPopup items={assignedItems} />
                            </Select.Root>
                          ) : (
                            <p className="custom-scenario-hint">
                              {text.unattendedNote}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="custom-scenario-field">
                        <span className="scenario-step-field-label">
                          {text.startsAfterLabel}
                        </span>
                        <div className="scenario-prereq-chips">
                          {props.steps
                            .filter((other) => other.stepKey !== step.stepKey)
                            .map((other) => {
                              const selected = step.prerequisites.includes(
                                other.stepKey,
                              );
                              const blocked =
                                !selected &&
                                wouldStepPrerequisiteCycle(
                                  props.steps,
                                  step.stepKey,
                                  other.stepKey,
                                );
                              return (
                                <button
                                  key={other.stepKey}
                                  type="button"
                                  className={
                                    selected
                                      ? "scenario-chip scenario-chip-active"
                                      : "scenario-chip"
                                  }
                                  aria-pressed={selected}
                                  disabled={blocked}
                                  title={
                                    blocked ? text.cycleBlockedTitle : undefined
                                  }
                                  onClick={() => {
                                    if (blocked) return;
                                    updateStep(step.stepKey, (curr) => {
                                      const nextPrereqs = selected
                                        ? curr.prerequisites.filter(
                                            (p) => p !== other.stepKey,
                                          )
                                        : [
                                            ...curr.prerequisites,
                                            other.stepKey,
                                          ];
                                      return {
                                        ...curr,
                                        prerequisites: nextPrereqs,
                                      };
                                    });
                                  }}
                                >
                                  {other.label}
                                </button>
                              );
                            })}
                        </div>
                        <p className="custom-scenario-hint">
                          {text.startsAfterHint}
                        </p>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Single quiet Add step action */}
      <div className="scenario-dag-footer">
        <Button
          type="button"
          variant="secondary"
          disabled={props.steps.length >= 48}
          onClick={handleAddStep}
        >
          {text.addStep}
        </Button>
        <span className="custom-scenario-hint">{text.footerHint}</span>
      </div>
    </div>
  );
}
