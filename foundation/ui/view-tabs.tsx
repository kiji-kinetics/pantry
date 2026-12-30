import React from "react";
import "./view-tabs.css";

export type ViewTab = {
  readonly id: string;
  readonly label: string;
  readonly selected: boolean;
  readonly select: () => void;
  readonly attention?: { readonly count: number; readonly label: string };
};

export function ViewTabs(props: {
  readonly label: string;
  readonly tabs: readonly ViewTab[];
}): React.ReactNode {
  return (
    <div className="pantry-view-tabs" role="group" aria-label={props.label}>
      {props.tabs.map(renderViewTab)}
    </div>
  );
}

function renderViewTab(tab: ViewTab): React.ReactNode {
  const attention = tab.attention;
  return (
    <button
      type="button"
      key={tab.id}
      className="pantry-view-tab"
      aria-pressed={tab.selected}
      onClick={tab.select}
    >
      {tab.label}
      {attention === undefined ? null : (
        <span className="pantry-view-tab-attention">
          {" "}
          {attention.count}
          <span className="visually-hidden"> {attention.label}</span>
          <span className="pantry-view-tab-dot" aria-hidden="true" />
        </span>
      )}
    </button>
  );
}
