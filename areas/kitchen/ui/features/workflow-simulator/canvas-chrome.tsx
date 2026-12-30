import React from "react";
import { CanvasConsole, CanvasMenu } from "@kiji-kinetics/ui/canvas-chrome";
import { useCanvasChrome } from "@kiji-kinetics/ui/console-tools";
import { useLanguage } from "@kiji-kinetics/ui/language";
import { workspacePageText } from "@kiji-kinetics/ui/page-names";
import "./canvas-chrome.css";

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
