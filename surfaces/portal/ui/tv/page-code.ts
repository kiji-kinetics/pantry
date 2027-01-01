import React from "react";

export const PanelDisplay = React.lazy(async () => ({
  default: (
    await import("@kiji-kinetics/area-devices/ui/features/devices/panel-display")
  ).PanelDisplay,
}));
