import React from "react";
import type { LedgerDraft } from "@kiji-kinetics/ledger-contracts";
import { readUnlinkedSender } from "@kiji-kinetics/area-books-contract/ui/books-view";
import { useMessages } from "@kiji-kinetics/ui/language";

import { BOOKS_MESSAGES } from "./books-messages";

/**
 * The person's check of the supplier of a bill from a mail sender with no
 * link (Plan 110 phase 3): its confirm needs the check (`supplierChecked`),
 * on the row's bar and in the band of its document alike. Any other row
 * needs none.
 */
export function useSupplierCheck(
  draft: Pick<LedgerDraft, "reason" | "counterparty">,
): Readonly<{
  /** The check box, or null for a row that needs none. */
  view: (disabled: boolean) => React.ReactNode;
  checked: boolean;
  /** The confirm waits for the check. */
  blocks: boolean;
}> {
  const text = useMessages(BOOKS_MESSAGES).journal;
  const unlinked = readUnlinkedSender(draft.reason) !== null;
  const [checked, setChecked] = React.useState(false);
  return {
    checked,
    blocks: unlinked && !checked,
    view: (disabled) =>
      unlinked ? (
        <label className="books-supplier-check">
          <input
            type="checkbox"
            checked={checked}
            disabled={disabled}
            onChange={(event) => setChecked(event.currentTarget.checked)}
          />
          {text.supplierCheck(draft.counterparty)}
        </label>
      ) : null,
  };
}
