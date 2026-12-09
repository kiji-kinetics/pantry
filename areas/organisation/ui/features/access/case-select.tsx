import React from "react";
import type { AccessControlOption } from "@kiji-kinetics/control-api/portal/access-models";
import { Select } from "@kiji-kinetics/ui/select";
import { useMessages } from "@kiji-kinetics/ui/language";
import { portalLanguage } from "@kiji-kinetics/ui/language-state";
import { ACCESS_MESSAGES } from "./access-messages";
import { serverLabel } from "./presentation";

/**
 * The Case choice of Related Cases and On screen: the Cases that the reader
 * may see, and an empty choice. A Case with no current revision is shown
 * and cannot be chosen.
 */
export function CaseSelect(props: {
  readonly id: string;
  readonly cases: readonly AccessControlOption[];
  readonly value: string;
  readonly onChange: (value: string | null) => void;
  readonly disabled: boolean;
  readonly triggerRef?: React.Ref<HTMLButtonElement>;
}): React.ReactNode {
  const messages = useMessages(ACCESS_MESSAGES);
  const noCase = { value: "", label: messages.selectCurrentCase };
  return (
    <label htmlFor={props.id}>
      {messages.case}
      <Select.Root
        items={[noCase, ...props.cases.map(caseItem)]}
        value={props.value}
        onValueChange={props.onChange}
        disabled={props.disabled}
      >
        <Select.Trigger id={props.id} ref={props.triggerRef}>
          <Select.Value />
        </Select.Trigger>
        <Select.Popup>
          <Select.Item value={noCase.value}>{noCase.label}</Select.Item>
          {props.cases.map(renderCaseOption)}
        </Select.Popup>
      </Select.Root>
    </label>
  );
}

function caseItem(
  option: AccessControlOption,
): Readonly<{ value: string; label: string }> {
  return {
    value: option.refId,
    label: serverLabel(option.label, portalLanguage()),
  };
}

function renderCaseOption(option: AccessControlOption): React.ReactNode {
  return (
    <Select.Item
      key={option.refId}
      value={option.refId}
      disabled={option.revision === null}
    >
      {serverLabel(option.label, portalLanguage())}
    </Select.Item>
  );
}
