import React from "react";

import { cancelDialog, useSyncedDialog } from "@kiji-kinetics/ui/dialog";

/**
 * A modal of the Devices page. Its content mounts when it opens and stays
 * while it fades out, so that each open starts the content again.
 */
export function DevicesDialog(
  props: Readonly<{
    open: boolean;
    close: () => void;
    className: string;
    labelledBy: string;
    children: React.ReactNode;
  }>,
): React.ReactNode {
  const dialog = React.useRef<HTMLDialogElement>(null);
  const present = useSyncedDialog(dialog, props.open);
  return (
    <dialog
      ref={dialog}
      className={props.className}
      aria-labelledby={props.labelledBy}
      onCancel={cancelDialog.bind(null, props.close)}
    >
      {present ? props.children : null}
    </dialog>
  );
}
