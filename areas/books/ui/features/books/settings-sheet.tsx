import React from "react";
import { useMessages } from "@kiji-kinetics/ui/language";

import { BOOKS_MESSAGES } from "./books-messages";
import type { SetUpBooks } from "./books-format";
import { OfficeRuleSettings } from "./office-rule";
import { ReceiptLimitChoice } from "./receipt-forms";

/*
 * The Settings sheet of the Books workbook: the rules of the books that stay
 * until a person changes them, in one place and out of the daily work. The
 * receipts: the limit under which a receipt posts by itself (D4), and the
 * office rule of the receipt photos. The receipt panel and the Documents
 * sheet say each rule in one line, with the way here.
 */
export function SettingsSheet(
  props: Readonly<{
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
  const text = useMessages(BOOKS_MESSAGES).settings;
  return (
    <div className="books-sheet books-settings">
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
  );
}
