import React from "react";
import { Button, CenterDialog, useMutation } from "@kiji-kinetics/ui/index";
import { useMessages } from "@kiji-kinetics/ui/language";

import { BOOKS_MESSAGES } from "./books-messages";
import { booksToday, failureText } from "./books-format";
import {
  PAID_NOW,
  PaidByChoice,
  ReceiptPicker,
  type PaidNow,
} from "./receipt-forms";
import { addReceipt } from "./requests";
import "./books.css";

const ADD = "add";

export function RegisterReceipt(
  props: Readonly<{ organisationId: string }>,
): React.ReactNode {
  const messages = useMessages(BOOKS_MESSAGES);
  const text = messages.register;
  const [open, setOpen] = React.useState(false);
  const [paidBy, setPaidBy] = React.useState<PaidNow>("drawer");
  const [sent, setSent] = React.useState(false);
  const add = useMutation(
    (change: Readonly<{ file: File; paidBy: PaidNow }>, key: string) =>
      addReceipt(
        props.organisationId,
        change.file,
        booksToday(null),
        { paidBy: change.paidBy },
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
      <CenterDialog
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
                options={PAID_NOW}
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
      </CenterDialog>
    </>
  );
}
