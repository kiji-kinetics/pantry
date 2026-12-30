import React from "react";
import { X } from "lucide-react";

import { isPrimaryNavigationClick } from "@kiji-kinetics/ui/page-address";

export function RecordClose(props: {
  readonly href: string;
  readonly label: string;
  readonly onClose: () => void;
}): React.ReactNode {
  return (
    <a
      className="brain-record-close"
      href={props.href}
      aria-label={props.label}
      onClick={(event) => {
        if (!isPrimaryNavigationClick(event)) return;
        event.preventDefault();
        props.onClose();
      }}
    >
      <X size={16} strokeWidth={1.6} aria-hidden="true" />
    </a>
  );
}
