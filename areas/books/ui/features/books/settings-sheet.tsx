import React from "react";
import { CenterDialog } from "@kiji-kinetics/ui/index";
import { useMessages } from "@kiji-kinetics/ui/language";

import { BOOKS_MESSAGES } from "./books-messages";
import type { SetUpBooks } from "./books-format";
import { OfficeRuleSettings } from "./office-rule";
import { ReceiptLimitChoice } from "./receipt-forms";

/*
 * The Settings of the Books workbook, a dialog that the gear of the heading
 * opens over the sheet that shows: the rules of the books that stay until a
 * person changes them, in one place and out of the daily work. The
 * receipts: the limit under which a receipt posts by itself (D4), and the
 * office rule of the receipt photos. The receipt panel and the Documents
 * sheet say each rule in one line, with the way here.
 */
export function SettingsDialog(
  props: Readonly<{
    open: boolean;
    close: () => void;
    organisationId: string;
    view: SetUpBooks;
    busy: boolean;
    /** The error of the last change of the limit, or null. */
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
