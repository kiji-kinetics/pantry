import React from "react";
import type { BooksPaidBy } from "@kiji-kinetics/area-books-contract/ui/books-view";
import { Button, SideDrawer, useMutation } from "@kiji-kinetics/ui/index";
import { useMessages } from "@kiji-kinetics/ui/language";

import { BOOKS_MESSAGES } from "./books-messages";
import { failureText } from "./books-format";
import { PaidByChoice, ReceiptPicker } from "./receipt-forms";
import { addReceipt } from "./requests";
import "./books.css";

/*
 * Add a receipt from the Register (Plan 110, phase 5): an operator takes the
 * photo of a receipt, says who paid, and the receipt waits in the Books for
 * an admin. An operator sends no file in a chat, so this is the route. The
 * Register of Café shows it; the books stay hidden from the operator.
 */

const ADD = "add";

function today(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

export function RegisterReceipt(
  props: Readonly<{ organisationId: string }>,
): React.ReactNode {
  const messages = useMessages(BOOKS_MESSAGES);
  const text = messages.register;
  const [open, setOpen] = React.useState(false);
  const [paidBy, setPaidBy] = React.useState<BooksPaidBy>("drawer");
  /** True after the receipt went to the Books. */
  const [sent, setSent] = React.useState(false);
  const add = useMutation(
    (change: Readonly<{ file: File; paidBy: BooksPaidBy }>, key: string) =>
      addReceipt(
        props.organisationId,
        change.file,
        today(),
        change.paidBy,
        key,
      ),
  );
  const state = add.state(ADD);
  const busy = state.kind === "running";
  const again = () => {
    add.reset(ADD);
    setSent(false);
    setPaidBy("drawer");
  };
  return (
    <>
      <Button
        variant="secondary"
        onClick={() => {
          again();
          setOpen(true);
        }}
      >
        {text.button}
      </Button>
      <SideDrawer
        open={open}
        title={text.title}
        close={() => setOpen(false)}
        {...(sent
          ? {
              footer: (
                <div className="books-band-actions">
                  <Button variant="secondary" onClick={again}>
                    {text.another}
                  </Button>
                  <Button variant="primary" onClick={() => setOpen(false)}>
                    {text.done}
                  </Button>
                </div>
              ),
            }
          : {})}
      >
        <div className="side-drawer-body books-register-receipt">
          {sent ? (
            <p role="status">{text.waits}</p>
          ) : (
            <>
              <PaidByChoice
                value={paidBy}
                disabled={busy}
                onChange={setPaidBy}
              />
              <ReceiptPicker
                busy={busy}
                hint={text.hint}
                choose={(file) =>
                  void add.run(ADD, { file, paidBy }).then((outcome) => {
                    if (outcome.kind === "done") setSent(true);
                  })
                }
              />
              {state.kind === "failed" ? (
                <p className="error-text" role="alert">
                  {failureText(state.error, messages)}
                </p>
              ) : null}
            </>
          )}
        </div>
      </SideDrawer>
    </>
  );
}
