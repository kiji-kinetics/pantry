import type { Variant } from "@kiji-kinetics/type-utils";
import initGuition from "../../../guition.wasm?init";
import {
  createGuition,
  guitionImports,
  renderGuition,
  type Renderer,
} from "../../../guition";
import React from "react";
import { useMessages } from "@kiji-kinetics/ui/language";
import {
  panelFact,
  panelSize,
  sourceOf,
  type Layout,
  type PanelFact,
  type Widget,
} from "@kiji-kinetics/control-api/portal/touchscreen";
import { propertyOf, type Sources } from "./panel-canvas";
import { PANEL_MESSAGES } from "./panel-messages";

type MeasureBinding = Variant<
  Variant<Widget["content"], "alert">["binding"],
  "measure"
>;
export type PreviewMode =
  | { kind: "normal" }
  | { kind: "offline" | "fault" | "stale"; deviceId: string }
  | {
      kind: "triggered" | "withinLimit";
      binding: MeasureBinding;
      value: number;
    };

type Props = Readonly<{
  name: string;
  revision: number;
  widgets: Layout;
  sources: Sources;
  stale: boolean;
  mode: PreviewMode;
}>;

function currentFact(
  widget: Widget,
  sources: Sources,
  stale: boolean,
): PanelFact {
  const { content } = widget;
  if (content.kind === "timer" || content.kind === "text")
    return { kind: content.kind };
  const source = sources.get(sourceOf(content) ?? "");
  if (!source) return { kind: "state", state: "missing" };
  if (stale) return { kind: "state", state: "stale" };
  return panelFact(
    source.device,
    content.kind,
    propertyOf(widget, source)?.points,
  );
}

function previewFact(widget: Widget, props: Props, now: number): PanelFact {
  const { mode, sources, stale } = props;
  const { content } = widget;
  const fact = currentFact(widget, sources, stale);
  switch (mode.kind) {
    case "normal":
      return fact;
    case "offline":
    case "fault":
      return sourceOf(content) === mode.deviceId
        ? { kind: "state", state: mode.kind }
        : fact;
    case "stale":
      if (!("binding" in content) || sourceOf(content) !== mode.deviceId)
        return fact;
      return { kind: "value", points: [{ at: now - 300_000, value: 0 }] };
    case "triggered":
    case "withinLimit": {
      if (!("binding" in content)) return fact;
      const binding = content.binding;
      if (
        binding.kind !== "measure" ||
        binding.deviceId !== mode.binding.deviceId ||
        binding.name !== mode.binding.name ||
        binding.unit !== mode.binding.unit
      )
        return fact;
      const points =
        fact.kind === "value" && content.kind === "trend"
          ? fact.points.slice(-59)
          : [];
      return {
        kind: "value",
        points: [...points, { at: now, value: mode.value }],
      };
    }
  }
}

function previewFeed(props: Props, now: number) {
  const widgets = props.widgets.map((widget) => {
    const { content } = widget;
    if (content.kind !== "status" || widget.label || !content.deviceId)
      return widget;
    const name = props.sources.get(content.deviceId)?.device.name ?? "";
    return { ...widget, label: name.slice(0, 32) };
  });
  return {
    name: props.name,
    revision: props.revision,
    widgets,
    facts: widgets.map((widget) => previewFact(widget, props, now)),
  };
}

async function loadRenderer() {
  return createGuition(await initGuition(guitionImports));
}

let renderer: Promise<Renderer> | undefined;

function draw(canvas: HTMLCanvasElement, api: Renderer, props: Props) {
  const now = Date.now();
  const frame = renderGuition(api, previewFeed(props, now), now);
  if (!frame) return false;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas unavailable");
  const image = context.createImageData(panelSize.width, panelSize.height);
  const pixels = new Uint16Array(
    api.memory.buffer,
    frame,
    image.data.length / 4,
  );
  let i = 0;
  for (const pixel of pixels) {
    image.data[i * 4] = Math.floor(((pixel >> 11) * 255) / 31);
    image.data[i * 4 + 1] = Math.floor((((pixel >> 5) & 63) * 255) / 63);
    image.data[i * 4 + 2] = Math.floor(((pixel & 31) * 255) / 31);
    image.data[i * 4 + 3] = 255;
    i++;
  }
  context.putImageData(image, 0, 0);
  const bytes = new Uint8Array(api.memory.buffer, api.labels());
  canvas.setAttribute(
    "aria-label",
    new TextDecoder().decode(bytes.subarray(0, bytes.indexOf(0))),
  );
  return true;
}

export function GuitionPreview(props: Props) {
  const words = useMessages(PANEL_MESSAGES);
  const canvas = React.useRef<HTMLCanvasElement>(null);
  const [state, setState] = React.useState<
    "loading" | "ready" | "rejected" | "failed"
  >("loading");
  React.useLayoutEffect(() => {
    const target = canvas.current;
    if (!target) return;
    let active = true;
    let timer: number | undefined;
    function refresh(api: Renderer) {
      if (!active || !target) return;
      try {
        if (!draw(target, api, props)) {
          setState("rejected");
          return;
        }
        setState("ready");
        timer = window.setTimeout(refresh, 1000, api);
      } catch {
        setState("failed");
      }
    }
    renderer ??= loadRenderer();
    renderer.then(refresh, () => {
      renderer = undefined;
      if (active) setState("failed");
    });
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [props]);
  return (
    <div className="panel-frame guition-preview">
      <canvas
        ref={canvas}
        role="img"
        width={panelSize.width}
        height={panelSize.height}
        hidden={state !== "ready"}
      />
      {state === "loading" && <p role="status">{words.loading}</p>}
      {state === "failed" && <p role="alert">{words.rendererFailed}</p>}
      {state === "rejected" && <p role="alert">{words.rendererRejected}</p>}
    </div>
  );
}
