import React from "react";

import type { AccessControlOption } from "@kiji-kinetics/control-api/portal/access-models";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { Select } from "@kiji-kinetics/ui/select";
import { serverLabel } from "./presentation";

export {
  cancelDialog,
  DialogHeading,
  syncDialog,
} from "@kiji-kinetics/ui/dialog";

export function findOption(
  options: readonly AccessControlOption[],
  refId: string,
): AccessControlOption | null {
  for (const option of options) {
    if (option.refId === refId) return option;
  }
  return null;
}

/** The Select item value and label of an access option. */
export function optionItem(
  option: AccessControlOption,
): Readonly<{ value: string; label: string }> {
  return { value: option.refId, label: optionText(option) };
}

export function renderOption(option: AccessControlOption): React.ReactNode {
  return (
    <Select.Item
      key={option.refId}
      value={option.refId}
      disabled={option.availability !== "available"}
    >
      {optionText(option)}
    </Select.Item>
  );
}

/** An option's name and detail, which the server words, in the language. */
function optionText(option: AccessControlOption): string {
  const language = portalLanguage();
  return `${serverLabel(option.label, language)} · ${serverLabel(option.detail, language)}`;
}
