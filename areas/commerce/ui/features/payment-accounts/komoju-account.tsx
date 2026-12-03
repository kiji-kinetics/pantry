import React from "react";
import { Button } from "@kiji-kinetics/ui/index";
import type { KomojuPaymentAccount } from "@kiji-kinetics/control-api/portal/payment-accounts";
import { PAYMENT_METHODS } from "@kiji-kinetics/commerce-control-api/portal/checkout-payment-routes";
import { useMessages } from "@kiji-kinetics/ui/language";
import { paymentMethodName } from "./method-names";
import { PAYMENT_ACCOUNT_MESSAGES } from "./payment-account-messages";
import { AccountFailure } from "./account-failure";

import {
  connectKomojuAccount,
  paymentAccountErrorMessage,
  readKomojuPaymentAccounts,
} from "./api";
import "./komoju-account.css";

const DEFAULT_METHODS: readonly string[] = [
  "konbini",
  "bank_transfer",
  "pay_easy",
  "paypay",
];
const DEFAULT_DAYS = 3;

type KomojuForm = Readonly<{
  publishableKey: string;
  secretKey: string;
  webhookSecret: string;
  methods: readonly string[];
  days: string;
}>;

/**
 * The shop's own KOMOJU account (Plan 98). An owner or an admin enters the
 * keys of the shop's KOMOJU account; Commerce keeps the secrets, and the
 * card shows the webhook URL to enter in KOMOJU's dashboard. KOMOJU has no
 * restricted key, so the card says that the secret key reaches the whole
 * KOMOJU account.
 */
export function KomojuPaymentAccountSetup(props: {
  readonly organisationId: string;
}): React.ReactNode {
  const { organisationId } = props;
  const all = useMessages(PAYMENT_ACCOUNT_MESSAGES);
  const text = all.komoju;
  const [accounts, setAccounts] = React.useState<
    readonly KomojuPaymentAccount[] | null
  >(null);
  const [replacing, setReplacing] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [failure, setFailure] = React.useState<string | null>(null);
  const [copied, setCopied] = React.useState(false);
  const [form, setForm] = React.useState<KomojuForm>(emptyForm(null));

  React.useEffect(() => {
    let current = true;
    readKomojuPaymentAccounts(organisationId).then(
      (listed) => {
        if (current) setAccounts(listed);
      },
      (error: unknown) => {
        if (current) setFailure(paymentAccountErrorMessage(error, "KOMOJU"));
      },
    );
    return () => {
      current = false;
    };
  }, [organisationId]);

  const save = async (): Promise<void> => {
    setBusy(true);
    setFailure(null);
    try {
      const account = await connectKomojuAccount(organisationId, {
        publishableKey: form.publishableKey.trim(),
        secretKey: form.secretKey.trim(),
        webhookSecret: form.webhookSecret.trim(),
        methods: form.methods,
        offlinePaymentDays: Number(form.days),
      });
      setAccounts([account]);
      setReplacing(false);
      // The page keeps no secret after the save.
      setForm(emptyForm(account));
    } catch (error) {
      setFailure(paymentAccountErrorMessage(error, "KOMOJU"));
    } finally {
      setBusy(false);
    }
  };

  if (accounts === null && failure === null)
    return <p className="field-hint">{text.reading}</p>;
  const account = accounts?.[0] ?? null;
  const failureText = <AccountFailure failure={failure} />;
  const keyWarning = (
    <p className="field-hint komoju-key-warning">{text.keyWarning}</p>
  );
  if (account !== null && !replacing)
    return (
      <div className="komoju-account">
        <dl className="integration-account-details komoju-account-details">
          <div>
            <dt>{text.mode}</dt>
            <dd>
              {account.environment === "production" ? text.live : text.test}
            </dd>
          </div>
          <div>
            <dt>{text.methods}</dt>
            <dd>
              {all.list(
                account.methods.map((method) => paymentMethodName(method)),
              )}
            </dd>
          </div>
          <div>
            <dt>{text.offlineDays}</dt>
            <dd>{text.days(account.offlinePaymentDays)}</dd>
          </div>
          <div>
            <dt>{text.webhookUrl}</dt>
            <dd>
              <code className="komoju-webhook-url">{account.webhookUrl}</code>
            </dd>
          </div>
        </dl>
        <p className="field-hint">{text.dashboardHint}</p>
        {keyWarning}
        <div className="komoju-account-actions">
          <Button
            variant="secondary"
            onClick={() => {
              void copyText(account.webhookUrl).then(setCopied);
            }}
          >
            {copied ? text.copied : text.copyUrl}
          </Button>
          <Button
            variant="secondary"
            onClick={() => {
              setForm(emptyForm(account));
              setFailure(null);
              setReplacing(true);
            }}
          >
            {text.replaceKeys}
          </Button>
        </div>
        {failureText}
      </div>
    );
  return (
    <>
      <p className="field-hint">{text.intro}</p>
      {keyWarning}
      {accounts === null ? null : (
        <form
          className="komoju-connect"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
          aria-label={replacing ? text.replaceLabel : text.connect}
        >
          <label>
            <span>{text.publishableKey}</span>
            <input
              name="publishableKey"
              value={form.publishableKey}
              onChange={(event) =>
                setForm({ ...form, publishableKey: event.currentTarget.value })
              }
              placeholder="pk_live_…"
              autoComplete="off"
              spellCheck={false}
              required
              disabled={busy}
            />
          </label>
          <label>
            <span>{text.secretKey}</span>
            <input
              name="secretKey"
              type="password"
              value={form.secretKey}
              onChange={(event) =>
                setForm({ ...form, secretKey: event.currentTarget.value })
              }
              placeholder="sk_live_…"
              autoComplete="off"
              spellCheck={false}
              required
              disabled={busy}
            />
          </label>
          <label>
            <span>{text.webhookSecret}</span>
            <input
              name="webhookSecret"
              type="password"
              value={form.webhookSecret}
              onChange={(event) =>
                setForm({ ...form, webhookSecret: event.currentTarget.value })
              }
              autoComplete="off"
              spellCheck={false}
              required
              disabled={busy}
            />
          </label>
          <fieldset className="komoju-methods" disabled={busy}>
            <legend>{text.methodsLegend}</legend>
            {PAYMENT_METHODS.map((method) => (
              <label key={method} className="komoju-method">
                <input
                  type="checkbox"
                  name="methods"
                  value={method}
                  checked={form.methods.includes(method)}
                  onChange={(event) => {
                    const checked = event.currentTarget.checked;
                    setForm({
                      ...form,
                      methods: PAYMENT_METHODS.filter((candidate) =>
                        candidate === method
                          ? checked
                          : form.methods.includes(candidate),
                      ),
                    });
                  }}
                />
                <span>{paymentMethodName(method)}</span>
              </label>
            ))}
          </fieldset>
          <label>
            <span>{text.daysLabel}</span>
            <input
              name="offlinePaymentDays"
              type="number"
              inputMode="numeric"
              min={1}
              max={30}
              value={form.days}
              onChange={(event) =>
                setForm({ ...form, days: event.currentTarget.value })
              }
              aria-describedby="komoju-days-hint"
              required
              disabled={busy}
            />
            <small id="komoju-days-hint">{text.daysHint}</small>
          </label>
          <div className="komoju-account-actions">
            <Button
              type="submit"
              variant="primary"
              disabled={busy || form.methods.length === 0}
            >
              {replacing ? text.saveKeys : text.connect}
            </Button>
            {replacing ? (
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => {
                  setForm(emptyForm(account));
                  setReplacing(false);
                  setFailure(null);
                }}
              >
                {all.cancel}
              </Button>
            ) : null}
          </div>
        </form>
      )}
      {failureText}
    </>
  );
}

function emptyForm(account: KomojuPaymentAccount | null): KomojuForm {
  return {
    publishableKey: "",
    secretKey: "",
    webhookSecret: "",
    methods: account?.methods ?? DEFAULT_METHODS,
    days: String(account?.offlinePaymentDays ?? DEFAULT_DAYS),
  };
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
