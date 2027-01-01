import type { PanelFeed } from "@kiji-kinetics/control-api/portal/touchscreen";

export function timerKey(panelId: string, widgetId: string) {
  return "pantry.timer." + panelId + "." + widgetId;
}
export function forgetPanelTimers(feed: PanelFeed, next: PanelFeed | null) {
  for (const widget of feed.widgets) {
    if (widget.content.kind !== "timer") continue;
    if (
      next?.panelId === feed.panelId &&
      next.widgets.some(
        (item) => item.id === widget.id && item.content.kind === "timer",
      )
    )
      continue;
    try {
      localStorage.removeItem(timerKey(feed.panelId, widget.id));
    } catch {}
  }
}
