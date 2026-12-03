import React from "react";
import { defineMessages } from "@kiji-kinetics/std/language";
import { Button } from "@kiji-kinetics/ui/index";
import { useMessages } from "@kiji-kinetics/ui/language";

const MESSAGES = defineMessages({
  en: { cancel: "Cancel" },
  ja: { cancel: "キャンセル" },
});

/**
 * A form in a side drawer: fields that scroll, and a foot with the failure and
 * the buttons, so that a person sees the failure wherever the fields stand.
 */
export function DrawerForm(
  props: Readonly<{
    busy: boolean;
    failure: string | null;
    submitLabel: string;
    onSubmit: () => void;
    onCancel: () => void;
    children: React.ReactNode;
  }>,
): React.ReactNode {
  const messages = useMessages(MESSAGES);
  return (
    <form
      className="vault-edit-form"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (!props.busy) props.onSubmit();
      }}
    >
      <div className="side-drawer-body vault-form-scroll">
        <div className="vault-form-fields">{props.children}</div>
      </div>
      <div className="vault-actions vault-form-footer">
        <DrawerFailure message={props.failure} />
        <Button variant="primary" type="submit" disabled={props.busy}>
          {props.submitLabel}
        </Button>
        <Button
          variant="secondary"
          disabled={props.busy}
          onClick={props.onCancel}
        >
          {messages.cancel}
        </Button>
      </div>
    </form>
  );
}

/** Why the last change of a drawer failed, or nothing. */
export function DrawerFailure(
  props: Readonly<{ message: string | null }>,
): React.ReactNode {
  return props.message === null ? null : (
    <p className="vault-failure" role="alert">
      {props.message}
    </p>
  );
}
