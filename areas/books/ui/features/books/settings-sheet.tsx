import React from "react";
import { CenterDialog } from "@kiji-kinetics/ui/index";
import { useMessages } from "@kiji-kinetics/ui/language";

import { BOOKS_MESSAGES } from "./books-messages";
import type { SetUpBooks } from "./books-format";
import { OfficeRuleSettings } from "./office-rule";
import { ReceiptLimitChoice } from "./receipt-forms";

export function SettingsDialog(
  props: Readonly<{
    open: boolean;
    close: () => void;
    organisationId: string;
    view: SetUpBooks;
    busy: boolean;
    error: string | null;
    changeLimit: (limit: number) => void;
    showDocument: (documentId: string) => void;
    reload: () => Promise<void>;
  }>,
): React.ReactNode {
  const messages = useMessages(BOOKS_MESSAGES);
  const text = messages.settings;
  return (
    <CenterDialog
      open={props.open}
      title={messages.workbook.settings}
      close={props.close}
      className="books-settings-dialog"
    >
      <div className="side-drawer-body books-settings">
        <section className="books-settings-group" aria-label={text.receipts}>
          <h3 className="books-close-title">{text.receipts}</h3>
          <ReceiptLimitChoice
            view={props.view}
            disabled={props.busy}
            onChange={props.changeLimit}
          />
          {props.error === null ? null : (
            <p className="error-text" role="alert">
              {props.error}
            </p>
          )}
        </section>
        <OfficeRuleSettings
          organisationId={props.organisationId}
          view={props.view}
          showDocument={props.showDocument}
          reload={props.reload}
        />
      </div>
    </CenterDialog>
  );
}
