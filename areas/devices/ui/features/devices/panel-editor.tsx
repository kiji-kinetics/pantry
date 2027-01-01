import type { Variant } from "@kiji-kinetics/type-utils";
import {
  ArrowLeft,
  Activity,
  Bell,
  ChartNoAxesCombined,
  ChevronDown,
  Copy,
  Eye,
  LayoutGrid,
  Layers,
  Monitor,
  Redo2,
  Target,
  Thermometer,
  Timer,
  Trash2,
  Type,
  Undo2,
  type LucideIcon,
} from "lucide-react";
import { CanvasViewport } from "@kiji-kinetics/ui/canvas-viewport";
import { panelSize } from "@kiji-kinetics/control-api/portal/touchscreen";
import { PanelScreens } from "./panel-screens";
import { operationRefusalWords } from "@kiji-kinetics/control/portal/operation-client";
import {
  parseLayout,
  initialLayoutId,
  type PanelWorkspace,
} from "@kiji-kinetics/control-api/portal/touchscreen";
import React from "react";
import type { DeviceView, KitchenDeviceView } from "@kiji-kinetics/control-api";
import { LeaveGuard } from "@kiji-kinetics/ui/leave-guard";
import {
  Button,
  ConfirmDialog,
  useLatestRead,
  useMutation,
} from "@kiji-kinetics/ui/index";
import { Select } from "@kiji-kinetics/ui/select";
import { useMessages, useLanguage } from "@kiji-kinetics/ui/language";
import type { CanvasRect } from "@kiji-kinetics/ui/canvas-geometry";
import {
  readPanelSamples,
  readPanels,
  readPanelVersion,
  changePanel,
} from "./requests";
import { type DeviceDay, sampleName } from "./status";
import { measuresOf } from "./measures";
import { GuitionPreview, type PreviewMode } from "./guition-preview";
import { PANEL_MESSAGES } from "./panel-messages";
import {
  PanelCanvas,
  propertyOf,
  widgetLabel,
  type Source,
  type Sources,
} from "./panel-canvas";
import {
  insertWidget,
  initialLayout,
  normalize,
  templateLayout,
  templateNames,
  type TemplateName,
} from "./panel-layout";
import {
  hasOverlap,
  sourceOf,
  type Widget,
  type Layout,
  type Kind,
  type Content,
} from "@kiji-kinetics/control-api/portal/touchscreen";
import "./panel-editor.css";

const widgetIcons: Record<Kind, LucideIcon> = {
  reading: Thermometer,
  trend: ChartNoAxesCombined,
  target: Target,
  alert: Bell,
  status: Activity,
  timer: Timer,
  text: Type,
};
function WidgetIcon({ kind }: Readonly<{ kind: Kind }>) {
  const Icon = widgetIcons[kind];
  return <Icon size={16} aria-hidden="true" />;
}
const kinds: readonly Kind[] = [
  "reading",
  "trend",
  "target",
  "alert",
  "status",
  "timer",
  "text",
];
const dimensions = ["x", "y", "width", "height"] as const;
type Choice = Readonly<{ value: string; label: string }>;
function Picker(
  props: Readonly<{
    label: string;
    items: readonly Choice[];
    value: string | null;
    choose: (id: string) => void;
    disabled?: boolean;
    placeholder?: string;
  }>,
) {
  const words = useMessages(PANEL_MESSAGES);
  return (
    <div className="panel-field">
      <span>{props.label}</span>
      <Select.Root
        items={props.items}
        disabled={props.disabled}
        value={props.value}
        onValueChange={(id) => {
          if (id !== null) props.choose(id);
        }}
      >
        <Select.Trigger aria-label={props.label}>
          <Select.Value placeholder={props.placeholder ?? words.choose} />
        </Select.Trigger>
        <Select.ItemsPopup items={props.items} />
      </Select.Root>
    </div>
  );
}
function eligible(device: DeviceView): device is KitchenDeviceView {
  return (
    device.kind === "kitchen_device" &&
    (device.enrollment === "active" || device.enrollment === "restricted")
  );
}
function useSources(
  organisationId: string,
  devices: readonly KitchenDeviceView[],
  widgets: Layout,
  refresh: number,
) {
  const required = new Set<string>();
  for (const widget of widgets) {
    const content = widget.content;
    if (!("binding" in content)) continue;
    const id = sourceOf(content);
    if (id && devices.some((device) => device.deviceId === id))
      required.add(id);
  }
  const [ids, setIds] = React.useState(() => Array.from(required));
  if (ids.length !== required.size || ids.some((id) => !required.has(id)))
    setIds(Array.from(required));
  const fetchSamples = React.useCallback(
    (signal: AbortSignal) => readPanelSamples(organisationId, ids, signal),
    [organisationId, ids],
  );
  const { read } = useLatestRead(fetchSamples, { reloadOn: refresh });
  const sources = new Map<string, Source>();
  for (const device of devices) {
    const samples =
      read.kind === "ready" ? read.value.get(device.deviceId) : undefined;
    sources.set(device.deviceId, {
      device,
      measures: measuresOf(samples ?? []),
    });
  }
  return { sources, loading: read.kind === "loading" };
}
function ready(widget: Widget, sources: Sources) {
  const { content } = widget;
  if (content.kind === "timer" || content.kind === "text") return true;
  const source = sources.get(sourceOf(content) ?? "");
  if (content.kind === "status") return source !== undefined;
  return propertyOf(widget, source) !== null;
}
function ComparisonFields({
  content,
  update,
}: Readonly<{
  content: Variant<Content, "target" | "alert">;
  update: (content: Content) => void;
}>) {
  const words = useMessages(PANEL_MESSAGES);
  const reference =
    content.kind === "target" ? content.target : content.threshold;
  const label = content.kind === "target" ? words.target : words.threshold;
  const unit = content.binding.kind === "measure" ? content.binding.unit : "";
  return (
    <>
      {content.kind === "alert" ? (
        <Picker
          label={words.alertWhen}
          items={[
            { value: "above", label: words.above },
            { value: "below", label: words.below },
          ]}
          value={content.direction}
          choose={(direction) => {
            if (direction === "above" || direction === "below")
              update({ ...content, direction });
          }}
        />
      ) : null}
      <label className="panel-field">
        {label}
        {unit ? " (" + unit + ")" : ""}
        <input
          type="number"
          step="0.1"
          min={-99999.9}
          max={99999.9}
          key={reference}
          defaultValue={reference}
          onKeyDown={blurOnEnter}
          onBlur={(event) => {
            const field = event.currentTarget;
            const value = field.valueAsNumber;
            if (field.validity.valid && Number.isSafeInteger(value * 10)) {
              if (content.kind === "target")
                update({ ...content, target: value });
              else update({ ...content, threshold: value });
            }
            field.value = String(reference);
          }}
        />
      </label>
      <p>{words.displayOnly}</p>
    </>
  );
}
function Inspector({
  widget,
  sources,
  change,
  remove,
  loading,
}: Readonly<{
  widget: Widget;
  sources: Sources;
  change: (widget: Widget) => void;
  remove: () => void;
  loading: boolean;
}>) {
  const words = useMessages(PANEL_MESSAGES);
  const { content, rect } = widget;
  const id = sourceOf(content);
  const source = sources.get(id ?? "");
  const devices = Array.from(sources.values(), ({ device }) => ({
    value: device.deviceId,
    label: device.name + " · " + device.gatewayName,
  }));
  const property = propertyOf(widget, source);
  const properties =
    source?.measures
      .filter(
        (item) =>
          item.unit !== "open" ||
          (content.kind !== "target" && content.kind !== "alert"),
      )
      .map((item) => ({
        label: sampleName(item.name) + " (" + item.unit + ")",
        value: item.name,
      })) ?? [];
  const update = (next: Content) => change({ ...widget, content: next });
  return (
    <>
      <h3>
        <WidgetIcon kind={content.kind} />
        {words[content.kind]}
      </h3>
      <h4>{words.bounds}</h4>
      <div className="panel-coordinates" role="group" aria-label={words.bounds}>
        {dimensions.map((key, index) => (
          <label key={key}>
            {words.position[index]}
            <input
              type="number"
              key={rect[key]}
              defaultValue={rect[key]}
              onKeyDown={blurOnEnter}
              onBlur={(event) => {
                const input = event.currentTarget;
                if (Number.isFinite(input.valueAsNumber))
                  change({
                    ...widget,
                    rect: normalize({ ...rect, [key]: input.valueAsNumber }),
                  });
                input.value = String(rect[key]);
              }}
            />
          </label>
        ))}
      </div>
      <label className="panel-field">
        {words.label}
        <input
          maxLength={32}
          placeholder={widgetLabel(widget, source, words[content.kind])}
          value={widget.label}
          onChange={(event) => change({ ...widget, label: event.target.value })}
        />
      </label>
      {content.kind === "text" ? (
        <label className="panel-field">
          {words.note}
          <input
            type="text"
            maxLength={64}
            value={content.text}
            placeholder={words.writeNote}
            onChange={(event) =>
              update({ kind: "text", text: event.target.value })
            }
          />
        </label>
      ) : null}
      {content.kind === "timer" ? (
        <label className="panel-field">
          {words.minutes}
          <input
            type="number"
            min={1}
            max={999}
            key={content.minutes}
            defaultValue={content.minutes}
            onKeyDown={blurOnEnter}
            onBlur={(event) => {
              const minutes = event.currentTarget.valueAsNumber;
              if (Number.isInteger(minutes) && minutes > 0 && minutes <= 999)
                update({ kind: "timer", minutes });
              event.currentTarget.value = String(content.minutes);
            }}
          />
        </label>
      ) : null}
      {content.kind !== "timer" && content.kind !== "text" ? (
        <>
          <h4>{words.binding}</h4>
          <Picker
            label={words.source}
            items={devices}
            value={source?.device.deviceId ?? null}
            choose={(deviceId) => {
              if (content.kind === "status")
                update({ kind: "status", deviceId });
              else
                update({
                  ...content,
                  binding: { kind: "device", deviceId },
                });
            }}
          />
          {source && content.kind !== "status" ? (
            <>
              <Picker
                label={words.property}
                items={properties}
                value={property?.name ?? null}
                choose={(name) => {
                  const item = source.measures.find(
                    (measure) => measure.name === name,
                  );
                  if (item)
                    update({
                      ...content,
                      binding: {
                        kind: "measure",
                        deviceId: source.device.deviceId,
                        name,
                        unit: item.unit,
                      },
                    });
                }}
              />
              {loading ? <p>{words.loading}</p> : null}
              {!loading && !properties.length ? (
                <p>{words.noReadings}</p>
              ) : null}
            </>
          ) : null}
          {content.kind === "target" || content.kind === "alert" ? (
            <ComparisonFields content={content} update={update} />
          ) : null}
          {source ? (
            <p className="panel-source-summary">
              <b>{source.device.model}</b>
              {source.device.gatewayName}
            </p>
          ) : null}
        </>
      ) : null}
      <Button variant="link" onClick={remove}>
        <Trash2 size={15} aria-hidden="true" />
        {words.remove}
      </Button>
    </>
  );
}
function blurOnEnter(event: React.KeyboardEvent<HTMLInputElement>) {
  if (event.key === "Enter") event.currentTarget.blur();
}
type Props = Readonly<{
  admin: boolean;
  fleetReadAt: number;
  organisationId: string;
  devices: readonly DeviceView[];
  history: ReadonlyMap<string, DeviceDay>;
  refresh: number;
  stale: boolean;
  close: () => void;
}>;
export function PanelEditor(props: Props) {
  const words = useMessages(PANEL_MESSAGES);
  const [layoutId, openLayout] = React.useState(initialLayoutId);
  const load = React.useCallback(
    (signal: AbortSignal) => readPanels(props.organisationId, layoutId, signal),
    [props.organisationId, layoutId],
  );
  const { read, reload, retry } = useLatestRead(load, {
    reloadOn: props.fleetReadAt,
  });
  if (read.kind === "loading") return <p>{words.loading}</p>;
  if (read.kind === "failed")
    return (
      <>
        <p role="alert">{words.failure}</p>
        <Button onClick={props.close}>{words.back}</Button>
        <Button onClick={() => void retry()}>{words.refresh}</Button>
      </>
    );
  return (
    <DraftEditor
      {...props}
      key={read.value.draft.layoutId}
      openLayout={openLayout}
      workspace={read.value}
      reload={reload}
      stale={props.stale || read.stale}
    />
  );
}
function firstDraft(
  key: string,
  devices: readonly KitchenDeviceView[],
  history: ReadonlyMap<string, DeviceDay>,
) {
  try {
    const stored = localStorage.getItem(key);
    if (stored !== null) {
      const widgets = parseLayout(JSON.parse(stored));
      if (widgets) return widgets;
    }
  } catch {}
  return initialLayout(devices, history);
}
function PublishedVersions(
  props: Readonly<{
    organisationId: string;
    draft: PanelWorkspace["draft"];
    restore: (widgets: Layout) => void;
    disabled: boolean;
  }>,
) {
  const words = useMessages(PANEL_MESSAGES);
  const [version, select] = React.useState<string | null>(null);
  const { layoutId, versions } = props.draft;
  const load = React.useCallback(
    (signal: AbortSignal) =>
      version === null
        ? Promise.resolve(null)
        : readPanelVersion(
            props.organisationId,
            layoutId,
            Number(version),
            signal,
          ),
    [props.organisationId, layoutId, version],
  );
  const { read } = useLatestRead(load);
  if (!versions.length) return null;
  const widgets = read.kind === "ready" && !read.stale ? read.value : null;
  return (
    <>
      <Picker
        label={words.versions}
        value={version}
        choose={select}
        placeholder={words.selectVersion}
        items={versions.map((draft) => ({
          value: String(draft),
          label: "v" + draft,
        }))}
      />
      <Button
        disabled={props.disabled || !widgets}
        onClick={() => {
          if (widgets) {
            props.restore(widgets);
            select(null);
          }
        }}
      >
        {words.restore}
      </Button>
      {read.kind === "failed" ? <p role="alert">{words.failure}</p> : null}
      {version ? <p>{words.historyHint}</p> : null}
    </>
  );
}

function DraftEditor(
  props: Props & {
    workspace: PanelWorkspace;
    openLayout: (id: string) => void;
    reload: () => Promise<void>;
  },
) {
  const words = useMessages(PANEL_MESSAGES);
  const language = useLanguage();
  const key = "pantry:touchscreen:" + props.organisationId;
  const devices = props.devices.filter(eligible);
  const { draft, layouts } = props.workspace;
  const [layoutName, setLayoutName] = React.useState(draft.name);
  const [base, setBase] = React.useState<{
    revision: number;
    name: string;
    widgets: Layout | null;
  }>(() => ({
    name: draft.name,
    revision: draft.revision,
    widgets: draft.revision ? draft.widgets : null,
  }));
  const saved = base.widgets;
  const [widgets, setWidgets] = React.useState<Layout>(
    () => saved ?? firstDraft(key, devices, props.history),
  );
  const save = useMutation(
    changePanel.bind(null, props.organisationId),
    props.reload,
  );
  const [showPanels, setShowPanels] = React.useState(false);
  const conflict = draft.revision > base.revision;
  const [selected, setSelected] = React.useState<string | null>(
    widgets[0]?.id ?? null,
  );
  const [view, setView] = React.useState<"edit" | PreviewChoice>("edit");
  const [panelId, setPanelId] = React.useState<string | null>(null);
  const [clipped, setClipped] = React.useState(false);
  const [snap, setSnap] = React.useState(true);
  const [showTemplates, setShowTemplates] = React.useState(false);

  const [exit, setExit] = React.useState<
    { kind: "stay" } | { kind: "close" } | { kind: "switch"; layoutId: string }
  >({ kind: "stay" });

  const undo = React.useRef<Layout[]>([]);
  const redo = React.useRef<Layout[]>([]);
  const nameChanged = layoutName.trim() !== base.name;
  const dirty =
    nameChanged ||
    (saved === null ? undo.current.length > 0 : widgets !== saved);
  let note = words.draft;
  if (saved === widgets && !dirty) note = words.saved;
  const saveState = save.state("save");
  if (saveState.kind === "failed")
    note = operationRefusalWords(saveState.error)?.[language] ?? words.failure;
  if (conflict) note = words.conflict;
  const { sources, loading } = useSources(
    props.organisationId,
    devices,
    widgets,
    props.refresh,
  );
  const current = widgets.find((item) => item.id === selected);
  const editing = view === "edit";
  const panels = props.workspace.panels;
  const panel =
    panels.find((item) => item.id === panelId) ??
    panels.find((item) => item.assignment?.layoutId === draft.layoutId) ??
    panels[0];
  const published =
    panel &&
    !dirty &&
    panel.assignment?.layoutId === draft.layoutId &&
    panel.assignment.draft === base.revision;
  const previewRevision = published
    ? panel.revision
    : (panel?.revision ?? 0) + 1;
  const choices = editing ? [] : previewChoices(words, widgets, sources);
  const overlap = hasOverlap(widgets);
  const unbound = widgets.some(
    ({ content }) =>
      content.kind !== "text" &&
      content.kind !== "timer" &&
      !sources.has(sourceOf(content) ?? ""),
  );
  const unavailable = widgets.some((item) => !ready(item, sources));
  const blankNote = widgets.some(
    (item) => item.content.kind === "text" && !item.content.text.trim(),
  );
  const invalid = overlap || unbound || blankNote || clipped || !widgets.length;
  const commit = (next: Layout) => {
    if (JSON.stringify(next) === JSON.stringify(widgets)) return;
    undo.current.push(widgets);
    if (undo.current.length > 100) undo.current.shift();
    redo.current = [];

    setWidgets(next);
  };
  const change = (widget: Widget) =>
    commit(widgets.map((item) => (item.id === widget.id ? widget : item)));
  const add = (kind: Kind, x: number, y: number) => {
    const item = insertWidget(kind, x, y, snap, widgets);
    commit([...widgets, item]);
    setSelected(item.id);
  };
  const applyTemplate = (name: TemplateName) => {
    const next = templateLayout(name, words);
    commit(next);
    setSelected(next[0]?.id ?? null);
    setShowTemplates(false);
  };
  const remove = () => {
    const next = widgets.filter((item) => item.id !== selected);
    commit(next);
    setSelected(next[0]?.id ?? null);
  };
  const place = (rect: CanvasRect) => {
    if (current) change({ ...current, rect });
  };
  const travel = (from: Layout[], to: Layout[]) => {
    const next = from.pop();
    if (!next) return;
    to.push(widgets);
    setWidgets(next);

    if (!next.some((item) => item.id === selected))
      setSelected(next[0]?.id ?? null);
  };
  const saveDraft = async (copy: boolean) => {
    const layoutId = copy
      ? "layout_" + crypto.randomUUID().replaceAll("-", "")
      : draft.layoutId;
    const name = layoutName.trim();
    const result = await save.run("save", {
      kind: "save",
      widgets,
      layoutId,
      name,
      expected: copy ? 0 : base.revision,
    });
    if (result.kind !== "done") return;
    if (copy) {
      props.openLayout(layoutId);
      return;
    }
    setBase({ revision: result.value, name, widgets });
    try {
      localStorage.removeItem(key);
    } catch {}
  };
  const keys = (event: React.KeyboardEvent) => {
    if (
      !editing ||
      !(event.target instanceof HTMLElement) ||
      event.target.closest("input,button,[role=listbox]")
    )
      return;
    if ((event.ctrlKey || event.metaKey) && event.key === "z") {
      event.preventDefault();
      if (event.shiftKey) travel(redo.current, undo.current);
      else travel(undo.current, redo.current);
      return;
    }
    if (!current) return;
    const step = event.shiftKey ? 10 : 1;
    const { x, y } = current.rect;
    switch (event.key) {
      case "Backspace":
      case "Delete":
        remove();
        break;
      case "ArrowLeft":
        place(normalize({ ...current.rect, x: x - step }));
        break;
      case "ArrowRight":
        place(normalize({ ...current.rect, x: x + step }));
        break;
      case "ArrowUp":
        place(normalize({ ...current.rect, y: y - step }));
        break;
      case "ArrowDown":
        place(normalize({ ...current.rect, y: y + step }));
        break;
      default:
        return;
    }
    event.preventDefault();
  };
  return (
    <section className="panel-editor" onKeyDown={keys}>
      <LeaveGuard page="devices" unsaved={() => dirty} title={words.unsaved} />
      <ConfirmDialog
        open={exit.kind !== "stay"}
        busy={false}
        question={words.unsaved}
        consequence={words.discardHint}
        confirmLabel={words.discard}
        onConfirm={() => {
          if (exit.kind === "switch") props.openLayout(exit.layoutId);
          if (exit.kind === "close") props.close();
        }}
        close={() => setExit({ kind: "stay" })}
      />
      <div className="panel-toolbar">
        <Button
          variant="link"
          onClick={() => {
            if (dirty) setExit({ kind: "close" });
            else props.close();
          }}
        >
          <ArrowLeft size={16} aria-hidden="true" />
          {words.back}
        </Button>
        <h2>{words.title}</h2>
        {editing ? (
          <Picker
            label={words.layouts}
            items={layouts.map((layout) => ({
              value: layout.layoutId,
              label: layout.name,
            }))}
            value={draft.layoutId}
            disabled={save.busy}
            choose={(id) => {
              if (id === draft.layoutId) return;
              if (dirty) setExit({ kind: "switch", layoutId: id });
              else props.openLayout(id);
            }}
          />
        ) : panel ? (
          <Picker
            label={words.previewPanel}
            items={panels.map((item) => ({ value: item.id, label: item.name }))}
            value={panel.id}
            choose={setPanelId}
          />
        ) : null}
        <div className="panel-push" />
        <Button
          aria-expanded={showPanels}
          onClick={() => setShowPanels(!showPanels)}
        >
          <Monitor size={16} aria-hidden="true" />
          {words.screens} ({props.workspace.panels.length})
        </Button>
        {editing ? (
          <>
            <Button
              onClick={() => setView(currentPreview(words))}
              disabled={invalid || loading}
            >
              <Eye size={16} aria-hidden="true" />
              {words.preview}
            </Button>
            <Button
              variant="primary"
              disabled={
                save.busy ||
                conflict ||
                !layoutName.trim() ||
                (saved === widgets && !dirty)
              }
              onClick={() => void saveDraft(false)}
            >
              {words.save}
            </Button>
          </>
        ) : (
          <Button onClick={() => setView("edit")}>{words.edit}</Button>
        )}
      </div>
      {showPanels ? (
        <PanelScreens
          organisationId={props.organisationId}
          admin={props.admin}
          workspace={props.workspace}
          reload={props.reload}
          publishable={
            (editing || view.mode.kind === "normal") &&
            saved === widgets &&
            !dirty &&
            base.revision === draft.revision &&
            !props.stale &&
            !invalid &&
            !unavailable &&
            !save.busy
          }
        />
      ) : null}
      <div
        className="panel-work"
        data-canvas-workspace=""
        data-editing={editing}
      >
        {editing ? (
          <div className="panel-tools">
            <div className="panel-layout-controls">
              {" "}
              <label className="panel-field">
                {words.layoutName}
                <input
                  maxLength={64}
                  disabled={save.busy}
                  value={layoutName}
                  onChange={(event) => setLayoutName(event.target.value)}
                />
              </label>
              <Button
                disabled={!nameChanged || !layoutName.trim() || save.busy}
                onClick={() => void saveDraft(true)}
              >
                <Copy size={14} aria-hidden="true" />
                {words.copy}
              </Button>
              <PublishedVersions
                organisationId={props.organisationId}
                draft={draft}
                disabled={save.busy || conflict}
                restore={(previous) => {
                  commit(previous);
                  setSelected(previous[0]?.id ?? null);
                }}
              />
              {nameChanged ? <p>{words.copyHint}</p> : null}
            </div>
            <Button
              aria-expanded={showTemplates}
              onClick={() => setShowTemplates(!showTemplates)}
            >
              <LayoutGrid size={16} aria-hidden="true" />
              {words.templates}
              <ChevronDown size={14} aria-hidden="true" />
            </Button>
            {showTemplates ? (
              <div className="panel-templates">
                {templateNames.map((name) => (
                  <Button
                    key={name}
                    title={words.templateHint}
                    onClick={() => applyTemplate(name)}
                  >
                    <span
                      className="panel-template-icon"
                      data-template={name}
                      aria-hidden="true"
                    >
                      <i />
                      <i />
                      <i />
                    </span>
                    {words[name]}
                  </Button>
                ))}
              </div>
            ) : null}
            <h3>{words.widgets}</h3>
            <div className="panel-palette">
              {kinds.map((kind) => (
                <Button
                  key={kind}
                  draggable
                  onDragStart={(event) =>
                    event.dataTransfer.setData(
                      "application/x-pantry-widget",
                      kind,
                    )
                  }
                  onClick={() => add(kind, 384, 120)}
                >
                  <WidgetIcon kind={kind} />
                  {words[kind]}
                </Button>
              ))}
            </div>
            <h3>
              <Layers size={14} aria-hidden="true" />
              {words.layers}
            </h3>
            {widgets.map((item) => (
              <Button
                key={item.id}
                aria-pressed={selected === item.id}
                onClick={() => setSelected(item.id)}
              >
                <WidgetIcon kind={item.content.kind} />
                <span className="panel-layer-name">
                  {widgetLabel(
                    item,
                    sources.get(sourceOf(item.content) ?? ""),
                    words[item.content.kind],
                  )}
                </span>
                {"binding" in item.content &&
                item.content.binding.kind === "measure" &&
                item.content.kind !== "reading" &&
                item.label !== words[item.content.kind] ? (
                  <small>{words[item.content.kind]}</small>
                ) : null}
              </Button>
            ))}
          </div>
        ) : null}
        <div className="panel-stage">
          <CanvasViewport
            design={panelSize}
            fitKey={draft.layoutId + editing}
            label={layoutName + " · " + words.resolution}
            footer={
              editing ? (
                <>
                  <Button
                    aria-label={words.undo}
                    title={words.undo}
                    onClick={() => travel(undo.current, redo.current)}
                    disabled={!undo.current.length}
                  >
                    <Undo2 size={16} />
                  </Button>
                  <Button
                    aria-label={words.redo}
                    title={words.redo}
                    onClick={() => travel(redo.current, undo.current)}
                    disabled={!redo.current.length}
                  >
                    <Redo2 size={16} />
                  </Button>
                  <label title={words.help}>
                    <input
                      type="checkbox"
                      checked={snap}
                      onChange={(event) => setSnap(event.target.checked)}
                    />
                    {words.snap}
                  </label>
                </>
              ) : (
                <Picker
                  label={words.simulation}
                  value={view.value}
                  items={choices}
                  choose={(value) => {
                    const choice = choices.find((item) => item.value === value);
                    if (choice) setView(choice);
                  }}
                />
              )
            }
          >
            {() =>
              editing ? (
                <PanelCanvas
                  label={layoutName}
                  clipped={setClipped}
                  widgets={widgets}
                  selected={current}
                  sources={sources}
                  stale={props.stale}
                  loading={loading}
                  snap={snap}
                  select={setSelected}
                  place={place}
                  add={add}
                />
              ) : (
                <GuitionPreview
                  key={view.value}
                  mode={view.mode}
                  name={panel?.name ?? layoutName}
                  revision={previewRevision}
                  widgets={widgets}
                  sources={sources}
                  stale={props.stale}
                />
              )
            }
          </CanvasViewport>
        </div>
        {editing ? (
          <div className="panel-properties">
            {current ? (
              <Inspector
                key={current.id}
                widget={current}
                sources={sources}
                change={change}
                remove={remove}
                loading={loading}
              />
            ) : (
              <p>{words.empty}</p>
            )}
            {overlap ? <p role="alert">{words.overlap}</p> : null}
            {blankNote ? <p>{words.blankNote}</p> : null}
            {!loading && unbound ? <p>{words.unbound}</p> : null}
            {!loading && !unbound && unavailable ? (
              <p>{words.noSamples}</p>
            ) : null}
          </div>
        ) : null}
      </div>
      {!editing && (
        <p>
          {view.mode.kind === "normal" ? words.guitionPreview : words.simulated}
        </p>
      )}
      {clipped && !unbound ? <p role="alert">{words.clipped}</p> : null}
      <p role="status">
        {note} {saved === widgets ? "v" + base.revision : ""} · {words.local}
      </p>
    </section>
  );
}
type PreviewChoice = Choice & { mode: PreviewMode };

function currentPreview(words: typeof PANEL_MESSAGES.en): PreviewChoice {
  return { value: "normal", label: words.normal, mode: { kind: "normal" } };
}

function previewChoices(
  words: typeof PANEL_MESSAGES.en,
  widgets: Layout,
  sources: Sources,
) {
  const choices = [currentPreview(words)];
  const sensors = new Set<string>();
  const devices = new Set<string>();
  const alerts = widgets.filter((widget) => widget.content.kind === "alert");
  for (const { content } of widgets) {
    const id = sourceOf(content);
    if (!id) continue;
    devices.add(id);
    if ("binding" in content) sensors.add(id);
  }
  const targets = sensors.size ? sensors : devices;
  for (const deviceId of targets) {
    const suffix =
      targets.size > 1
        ? " · " + (sources.get(deviceId)?.device.name ?? words.missing)
        : "";
    for (const kind of ["offline", "stale", "fault"] as const) {
      if (kind === "stale" && !sensors.size) continue;
      choices.push({
        value: kind + ":" + deviceId,
        label: words[kind] + suffix,
        mode: { kind, deviceId },
      });
    }
  }
  for (const { id, label, content } of alerts) {
    if (content.kind !== "alert" || content.binding.kind !== "measure")
      continue;
    const direction = content.direction === "above" ? 1 : -1;
    const suffix =
      alerts.length > 1
        ? " · " +
          (label || content.binding.name) +
          " " +
          content.threshold +
          " " +
          content.binding.unit
        : "";
    for (const kind of ["withinLimit", "triggered"] as const) {
      const value =
        content.threshold + (kind === "triggered" ? direction : -direction);
      choices.push({
        value: kind + ":" + id,
        label: words[kind] + suffix,
        mode: { kind, binding: content.binding, value },
      });
    }
  }
  return choices;
}
