import React from "react";
import {
  booksOfficeRuleText,
  type BooksOfficeRuleRequest,
} from "@kiji-kinetics/area-books-contract/ui/office-rule";
import { ledgerLocalDate } from "@kiji-kinetics/ledger-contracts";
import { Button, SideDrawer, useMutation } from "@kiji-kinetics/ui/index";
import { useMessages } from "@kiji-kinetics/ui/language";

import { BOOKS_MESSAGES } from "./books-messages";
import { dayWords, failureText, type SetUpBooks } from "./books-format";
import { adoptOfficeRule } from "./requests";

/*
 * The office rule of the receipt photos (Plan 110), on the Documents sheet.
 * Without it, a receipt photo stays the original only within about 7
 * business days of its date; with it, each receipt from the rule's first day
 * has the business cycle (about 2 months) and then those days. The drawer
 * shows the text that the books keep, with the three names that the person
 * types; the rule itself is Japanese, as the tax office reads it.
 */

const ADOPT = "adopt";

const NO_NAMES: BooksOfficeRuleRequest = {
  business: "",
  manager: "",
  operator: "",
};

export function OfficeRuleLine(
  props: Readonly<{
    organisationId: string;
    view: SetUpBooks;
    showDocument: (documentId: string) => void;
    reload: () => Promise<void>;
  }>,
): React.ReactNode {
  const messages = useMessages(BOOKS_MESSAGES);
  const text = messages.officeRule;
  const rule = props.view.officeRule;
  const [open, setOpen] = React.useState(false);
  const [names, setNames] = React.useState<BooksOfficeRuleRequest>(NO_NAMES);
  const adopt = useMutation((request: BooksOfficeRuleRequest, key: string) =>
    adoptOfficeRule(props.organisationId, request, key),
  );
  const state = adopt.state(ADOPT);
  const busy = state.kind === "running";
  const today = ledgerLocalDate(new Date().toISOString(), props.view.timeZone);
  const complete = Object.values(names).every((name) => name.trim() !== "");
  const preview = booksOfficeRuleText(
    {
      business: names.business.trim() || text.blank,
      manager: names.manager.trim() || text.blank,
      operator: names.operator.trim() || text.blank,
    },
    {
      fromDate: rule?.fromDate ?? today,
      revisedOn: rule === null ? null : today,
    },
  );
  const field = (name: keyof BooksOfficeRuleRequest) => (
    <label className="books-labelled">
      <span className="books-field-label">{text.fields[name]}</span>
      <input
        className="books-field"
        value={names[name]}
        maxLength={80}
        placeholder={text.hints[name]}
        disabled={busy}
        onChange={(event) =>
          setNames((current) => ({ ...current, [name]: event.target.value }))
        }
      />
    </label>
  );
  return (
    <div className="books-sheet-tools books-office-rule">
      <p className="books-muted">
        {rule === null ? text.without : text.with(dayWords(rule.fromDate))}
      </p>
      {rule === null ? null : (
        <Button
          variant="link"
          onClick={() => props.showDocument(rule.documentId)}
        >
          {text.show}
        </Button>
      )}
      <Button
        variant="secondary"
        onClick={() => {
          adopt.reset(ADOPT);
          setOpen(true);
        }}
      >
        {rule === null ? text.adopt : text.revise}
      </Button>
      <SideDrawer
        open={open}
        title={text.title}
        close={() => setOpen(false)}
        footer={
          <div className="books-band-actions">
            <Button variant="secondary" onClick={() => setOpen(false)}>
              {text.cancel}
            </Button>
            <Button
              variant="primary"
              disabled={!complete || busy}
              onClick={() =>
                void adopt.run(ADOPT, names).then(async (outcome) => {
                  if (outcome.kind !== "done") return;
                  await props.reload();
                  setOpen(false);
                })
              }
            >
              {busy ? text.adopting : rule === null ? text.confirm : text.keep}
            </Button>
          </div>
        }
      >
        <div className="side-drawer-body books-office-rule-form">
          <p className="books-muted">
            {rule === null ? text.detail : text.reviseDetail}
          </p>
          {field("business")}
          {field("manager")}
          {field("operator")}
          {state.kind === "failed" ? (
            <p className="error-text" role="alert">
              {failureText(state.error, messages)}
            </p>
          ) : null}
          <span className="books-field-label">{text.textLabel}</span>
          <pre className="books-office-rule-text" lang="ja">
            {preview}
          </pre>
        </div>
      </SideDrawer>
    </div>
  );
}
