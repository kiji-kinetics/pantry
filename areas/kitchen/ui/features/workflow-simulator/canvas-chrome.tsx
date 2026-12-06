import React from "react";
import { CanvasConsole, CanvasMenu } from "@kiji-kinetics/ui/canvas-chrome";
import { useCanvasChrome } from "@kiji-kinetics/ui/console-tools";
import { useLanguage } from "@kiji-kinetics/ui/language";
import { workspacePageText } from "@kiji-kinetics/ui/page-names";
import "./canvas-chrome.css";

/**
 * The Simulator is a canvas page on a wide screen: the Portal draws no rail
 * and no top bar, so the 3D scene has the full window. This draws what
 * replaces them: a menu at the top left with the way home, and the console's
 * tools at the top right. On a narrow screen the shell draws its own bar and
 * this draws nothing.
 */
export function SimulatorCanvasChrome(): React.ReactNode {
  const chrome = useCanvasChrome();
  const name = workspacePageText("workflow-simulator", useLanguage()).title;
  if (chrome === null) return null;
  return (
    <>
      <CanvasMenu
        className="workflow-canvas-menu"
        chrome={chrome}
        label={name}
      />
      <CanvasConsole className="workflow-canvas-console" chrome={chrome} />
    </>
  );
}
