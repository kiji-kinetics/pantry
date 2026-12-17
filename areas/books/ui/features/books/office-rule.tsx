import React from "react";
import {
  booksOfficeRuleText,
  type BooksOfficeRuleRequest,
} from "@kiji-kinetics/area-books-contract/ui/office-rule";
import { ledgerLocalDate } from "@kiji-kinetics/ledger-contracts";
import { Button, useMutation } from "@kiji-kinetics/ui/index";
import { useMessages } from "@kiji-kinetics/ui/language";

import { BOOKS_MESSAGES } from "./books-messages";
import { dayWords, failureText, type SetUpBooks } from "./books-format";
import { adoptOfficeRule } from "./requests";

/*
 * The office rule of the receipt photos (Plan 110): its form in the Settings
 * dialog, and one line about it on the Documents sheet. Without it, a receipt
 * photo stays the original only within about 7 business days of its date;
 * with it, each receipt from the rule's first day has the business cycle
 * (about 2 months) and then those days. The form shows the text that the
 * books keep, with the three names that the person types; the rule itself is
 * Japanese, as the tax office reads it.
 */

const ADOPT = "adopt";

const NO_NAMES: BooksOfficeRuleRequest = {
  business: "",
  manager: "",
  operator: "",
};

/** The rule in one line of the Documents sheet, with the way to its setting. */
export function OfficeRuleNote(
  props: Readonly<{
    view: SetUpBooks;
    showDocument: (documentId: string) => void;
    openSettings: () => void;
  }>,
): React.ReactNode {
  const text = useMessages(BOOKS_MESSAGES).officeRule;
  const rule = props.view.officeRule;
  return (
    <p className="books-muted books-office-rule">
      {rule === null ? text.without : text.with(dayWords(rule.fromDate))}{" "}
      {rule === null ? (
        <Button variant="link" onClick={props.openSettings}>
          {text.adoptInSettings}
        </Button>
      ) : (
        <Button
          variant="link"
          onClick={() => props.showDocument(rule.documentId)}
        >
          {text.show}
        </Button>
      )}
    </p>
  );
}

/** The rule in the Settings dialog: its state, and the form of a new version. */
export function OfficeRuleSettings(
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
  // A shop with no rule sees the form; a shop with one opens it to revise.
  const [revising, setRevising] = React.useState(false);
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
  const close = () => {
    setRevising(false);
    setNames(NO_NAMES);
  };
  return (
    <section className="books-settings-group" aria-label={text.title}>
      <h3 className="books-close-title">{text.title}</h3>
      <p className="books-muted">
        {rule === null ? text.without : text.with(dayWords(rule.fromDate))}
      </p>
      {rule !== null && !revising ? (
        <div className="books-band-actions">
          <Button
            variant="link"
            onClick={() => props.showDocument(rule.documentId)}
          >
            {text.show}
          </Button>
          <Button
            variant="secondary"
            onClick={() => {
              adopt.reset(ADOPT);
              setRevising(true);
            }}
          >
            {text.revise}
          </Button>
        </div>
      ) : (
        <>
          <p className="books-muted">
            {rule === null ? text.detail : text.reviseDetail}
          </p>
          <div className="books-fields">
            {field("business")}
            {field("manager")}
            {field("operator")}
          </div>
          <span className="books-field-label">{text.textLabel}</span>
          <pre className="books-office-rule-text" lang="ja">
            {preview}
          </pre>
          {state.kind === "failed" ? (
            <p className="error-text" role="alert">
              {failureText(state.error, messages)}
            </p>
          ) : null}
          <div className="books-band-actions">
            {rule === null ? null : (
              <Button variant="secondary" disabled={busy} onClick={close}>
                {text.cancel}
              </Button>
            )}
            <Button
              variant="primary"
              disabled={!complete || busy}
              onClick={() =>
                void adopt.run(ADOPT, names).then(async (outcome) => {
                  if (outcome.kind !== "done") return;
                  await props.reload();
                  close();
                })
              }
            >
              {busy ? text.adopting : rule === null ? text.confirm : text.keep}
            </Button>
          </div>
        </>
      )}
    </section>
  );
}
