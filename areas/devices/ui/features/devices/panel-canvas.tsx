import React from "react";
import { Check, TriangleAlert, Play } from "lucide-react";
import { useMessages } from "@kiji-kinetics/ui/language";
import { Sparkline } from "@kiji-kinetics/ui/charts";
import {
  CanvasHandles,
  CanvasGuides,
  CanvasRulers,
} from "@kiji-kinetics/ui/canvas-tools";
import {
  resizeRect,
  snapMove,
  type CanvasRect,
  type Guide,
  type Handle,
} from "@kiji-kinetics/ui/canvas-geometry";
import type { KitchenDeviceView } from "@kiji-kinetics/control-api";
import { deviceStatus, elapsed, readingText, sampleName } from "./status";
import type { Measure } from "./measures";
import { panelLimits } from "./panel-layout";
import {
  headerHeight,
  panelSize,
  sourceOf,
  type Widget,
  type Layout,
  type Kind,
} from "@kiji-kinetics/control-api/portal/touchscreen";
import { PANEL_MESSAGES } from "./panel-messages";

export type Source = Readonly<{
  device: KitchenDeviceView;
  measures: readonly Measure[];
}>;
export type Sources = ReadonlyMap<string, Source>;
export function propertyOf(widget: Widget, source: Source | undefined) {
  const content = widget.content;
  if (!("binding" in content)) return null;
  const binding = content.binding;
  if (binding.kind !== "measure") return null;
  return (
    source?.measures.find(
      (item) => item.name === binding.name && item.unit === binding.unit,
    ) ?? null
  );
}
export function widgetLabel(
  widget: Widget,
  source: Source | undefined,
  fallback: string,
) {
  if (widget.label) return widget.label;
  const content = widget.content;
  if (content.kind === "status") return source?.device.name ?? fallback;
  if ("binding" in content && content.binding.kind === "measure")
    return sampleName(content.binding.name);
  return fallback;
}
function Value({
  widget,
  source,
  loading,
  stale,
}: Readonly<{
  widget: Widget;
  source: Source | undefined;
  loading: boolean;
  stale: boolean;
}>) {
  const words = useMessages(PANEL_MESSAGES);
  const content = widget.content;
  if (content.kind === "text")
    return <em>{content.text || words.writeNote}</em>;
  if (content.kind === "timer")
    return (
      <>
        <strong>{content.minutes.toString().padStart(2, "0")}:00</strong>
        <small className="panel-timer-action" title={words.timerSample}>
          <Play size={12} fill="currentColor" aria-hidden="true" />
          {words.start}
        </small>
      </>
    );
  if (sourceOf(content) === null) return <em>{words.choose}</em>;
  if (!source) return <em>{words.missing}</em>;
  if (stale) return <em>{words.stale}</em>;
  const device = source.device;
  const status = deviceStatus(device);
  if (
    content.kind === "status" ||
    device.needsAttention ||
    device.connection.state !== "connected"
  )
    return <em data-tone={status.tone}>{status.label}</em>;
  const measure = propertyOf(widget, source);
  if (!measure) return <em>{loading ? words.loading : words.missing}</em>;
  return (
    <ReadingValue widget={widget} unit={measure.unit} points={measure.points} />
  );
}
export function ReadingValue({
  widget,
  unit,
  points,
}: Readonly<{
  widget: Widget;
  unit: string;
  points: readonly { at: number; value: number }[];
}>) {
  const words = useMessages(PANEL_MESSAGES);
  const latest = points.at(-1);
  if (!latest) return <em>{words.missing}</em>;
  const content = widget.content;
  if (Date.now() - latest.at >= 5 * 60_000)
    return (
      <em>
        {words.stale} · {elapsed(latest.at)}
      </em>
    );
  let comparison = "";
  let triggered = false;
  let badge: React.ReactNode = null;
  if (content.kind === "target") {
    comparison = words.target + " " + readingText(content.target, unit);
    if (widget.rect.height >= 220 && widget.rect.width >= 204) {
      const delta = latest.value - content.target;
      badge =
        Math.abs(delta) < 0.05
          ? words.atTarget
          : words.distance(readingText(Math.abs(delta), unit), delta > 0);
    }
  }
  if (content.kind === "alert") {
    triggered =
      content.direction === "above"
        ? latest.value > content.threshold
        : latest.value < content.threshold;
    const symbol = content.direction === "above" ? ">" : "<";
    comparison =
      words.alert + " " + symbol + " " + readingText(content.threshold, unit);
    if (widget.rect.width >= 360 && widget.rect.height >= 148) {
      const warning = content.direction === "above" ? words.high : words.low;
      badge = triggered ? (
        <>
          <TriangleAlert size={16} aria-hidden="true" />
          {warning}
        </>
      ) : (
        <>
          <Check size={16} aria-hidden="true" />
          {words.withinLimit}
        </>
      );
    }
  }
  return (
    <>
      <strong data-alert={triggered}>{readingText(latest.value, unit)}</strong>
      {badge !== null ? (
        <>
          <span className="panel-badge">{badge}</span>
          <span className="panel-reference">
            {triggered ? "! " : ""}
            {comparison}
          </span>
        </>
      ) : null}
      <small data-alert={triggered}>
        {badge === null && triggered ? "! " : ""}
        {badge === null && comparison ? comparison + " · " : ""}
        {elapsed(latest.at)}
      </small>
      {content.kind === "trend" && widget.rect.width >= 272 ? (
        <Sparkline
          points={points}
          width={Math.floor(widget.rect.width * 0.46)}
          height={Math.floor(widget.rect.height * 0.5)}
          tone="busy"
        />
      ) : null}
    </>
  );
}
type Drag = Readonly<{
  id: string;
  pointer: number;
  startX: number;
  startY: number;
  origin: CanvasRect;
  handle: Handle | null;
  rect: CanvasRect;
  guides: readonly Guide[];
}>;
function dragTo(
  drag: Drag,
  event: React.PointerEvent,
  scale: number,
  widgets: Layout,
  free: boolean,
): Drag {
  const dx = (event.clientX - drag.startX) / scale;
  const dy = (event.clientY - drag.startY) / scale;
  const others = widgets
    .filter((item) => item.id !== drag.id)
    .map((item) => item.rect);

  const { origin, handle } = drag;
  if (handle === null) {
    const moved = snapMove(
      { ...origin, x: origin.x + dx, y: origin.y + dy },
      others,
      panelSize,
      panelLimits,
      free,
    );
    return { ...drag, ...moved };
  }
  const x = handle.includes("w")
    ? Math.max(-origin.x, dx)
    : Math.min(panelSize.width - origin.x - origin.width, dx);
  const y = handle.includes("n")
    ? Math.max(headerHeight - origin.y, dy)
    : Math.min(panelSize.height - origin.y - origin.height, dy);
  const resized = resizeRect(
    origin,
    handle,
    x,
    y,
    others,
    panelSize,
    panelLimits,
    { free, keepRatio: false },
  );
  return { ...drag, ...resized };
}
type Props = Readonly<{
  label: string;
  widgets: Layout;
  selected: Widget | undefined;
  sources: Sources;
  loading: boolean;
  stale: boolean;
  snap: boolean;
  clipped: (value: boolean) => void;
  select: (id: string) => void;
  place: (rect: CanvasRect) => void;
  add: (kind: Kind, x: number, y: number) => void;
}>;
export function clipsContent(screen: HTMLElement) {
  for (const label of screen.querySelectorAll<HTMLElement>(
    ".panel-widget > :is(strong,span,small,em)",
  )) {
    if (
      label.scrollWidth > label.clientWidth + 1 ||
      label.scrollHeight > label.clientHeight + 1
    )
      return true;
  }
  return false;
}
export function PanelCanvas(props: Props) {
  const words = useMessages(PANEL_MESSAGES);
  const stage = React.useRef<HTMLDivElement>(null);
  const surface = React.useRef<HTMLDivElement>(null);
  const [scale, setScale] = React.useState(1);
  const [drag, setDrag] = React.useState<Drag | null>(null);
  const { selected, widgets } = props;
  React.useLayoutEffect(() => {
    const node = stage.current;
    if (!node) return;
    const observer = new ResizeObserver(() =>
      setScale(node.clientWidth / panelSize.width),
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  React.useLayoutEffect(() => {
    if (surface.current && !drag) props.clipped(clipsContent(surface.current));
  }, [drag, widgets, props.sources, props.clipped]);
  const rect = drag?.rect ?? selected?.rect;
  const begin = (
    event: React.PointerEvent,
    item: Widget,
    handle: Handle | null,
  ) => {
    if (drag || event.button !== 0 || !surface.current || scale <= 0) return;
    event.preventDefault();
    surface.current.focus({ preventScroll: true });
    surface.current.setPointerCapture(event.pointerId);
    props.select(item.id);
    setDrag({
      id: item.id,
      pointer: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      handle,
      origin: item.rect,
      rect: item.rect,
      guides: [],
    });
  };
  return (
    <div className="panel-frame" ref={stage}>
      <CanvasRulers
        design={panelSize}
        width={scale * panelSize.width}
        ranges={
          rect
            ? [
                {
                  key: "self",
                  rect,
                  who: words.screen,
                  color: "#f29e4c",
                  agentColor: null,
                },
              ]
            : []
        }
      />
      <div
        className="panel-screen"
        ref={surface}
        tabIndex={0}
        style={{ transform: "scale(" + scale + ")" }}
        onPointerMove={(event) => {
          if (!drag || event.pointerId !== drag.pointer) return;
          if (
            drag.origin === drag.rect &&
            Math.hypot(
              event.clientX - drag.startX,
              event.clientY - drag.startY,
            ) < 2
          )
            return;
          setDrag(
            dragTo(drag, event, scale, widgets, !props.snap || event.altKey),
          );
        }}
        onPointerUp={(event) => {
          if (!drag || event.pointerId !== drag.pointer) return;
          if (drag.rect !== drag.origin) props.place(drag.rect);
          setDrag(null);
        }}
        onLostPointerCapture={() => setDrag(null)}
        onKeyDown={(event) => {
          if (drag) event.stopPropagation();
          if (event.key === "Escape" && drag) {
            setDrag(null);
          }
        }}
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          const kind = event.dataTransfer.getData(
            "application/x-pantry-widget",
          );
          if (
            kind !== "text" &&
            kind !== "target" &&
            kind !== "alert" &&
            kind !== "reading" &&
            kind !== "trend" &&
            kind !== "timer" &&
            kind !== "status"
          )
            return;
          const bounds = event.currentTarget.getBoundingClientRect();
          props.add(
            kind,
            (event.clientX - bounds.left) / scale,
            (event.clientY - bounds.top) / scale,
          );
        }}
      >
        <div className="panel-strip">
          <b>{props.label}</b>
          <span>{words.draft}</span>
        </div>
        {widgets.map((item) => {
          const current =
            drag?.id === item.id ? { ...item, rect: drag.rect } : item;
          const source = props.sources.get(sourceOf(item.content) ?? "");
          const title = widgetLabel(item, source, words[item.content.kind]);
          return (
            <div
              className="panel-widget"
              key={item.id}
              data-selected={item === selected}
              data-kind={item.content.kind}
              style={widgetStyle(current)}
              onPointerDown={(event) => begin(event, item, null)}
            >
              <span>{title}</span>
              <Value
                widget={current}
                source={source}
                loading={props.loading}
                stale={props.stale}
              />
            </div>
          );
        })}
        {selected && rect ? (
          <CanvasHandles
            rect={rect}
            scale={scale}
            begin={(event, handle) => begin(event, selected, handle)}
          />
        ) : null}
        {drag && drag.rect !== drag.origin ? (
          <output
            className="panel-measure"
            style={{ left: Math.min(drag.rect.x, 364), top: drag.rect.y - 32 }}
          >
            {drag.rect.width} × {drag.rect.height}
          </output>
        ) : null}
        {drag ? (
          <CanvasGuides guides={drag.guides} scale={scale} size={panelSize} />
        ) : null}
      </div>
    </div>
  );
}

function widgetInset(kind: Kind, box: CanvasRect) {
  if (kind === "text" && box.width >= 240) return 16;
  if (box.height < 100 || box.width < 150) return 8;
  return box.height < 124 ? 12 : 16;
}

export function widgetStyle({
  rect: box,
  content,
}: Widget): React.CSSProperties & { "--inset": string } {
  return {
    left: box.x,
    top: box.y,
    width: box.width,
    height: box.height,
    fontSize: Math.min(box.width / 8, box.height / 5, 16),
    containerType: "size",
    "--inset": widgetInset(content.kind, box) + "px",
  };
}
