import React from "react";
import type { LedgerDraft } from "@kiji-kinetics/ledger-contracts";
import { readUnlinkedSender } from "@kiji-kinetics/area-books-contract/ui/books-view";
import { useMessages } from "@kiji-kinetics/ui/language";

import { BOOKS_MESSAGES } from "./books-messages";

export function useSupplierCheck(
  draft: Pick<LedgerDraft, "reason" | "counterparty">,
): Readonly<{
  view: (disabled: boolean) => React.ReactNode;
  checked: boolean;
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
