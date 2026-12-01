import React from "react";
import { Button } from "@kiji-kinetics/ui/index";
import type { KomojuPaymentAccount } from "@kiji-kinetics/control-api/portal/payment-accounts";
import {
  PAYMENT_METHODS,
  PAYMENT_METHOD_LABELS,
  isPaymentMethod,
} from "@kiji-kinetics/commerce-control-api/portal/checkout-payment-routes";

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
    return <p className="field-hint">Reading the shop's KOMOJU account…</p>;
  const account = accounts?.[0] ?? null;
  const failureText =
    failure === null ? null : (
      <p className="error-text" role="alert">
        {failure}
      </p>
    );
  const keyWarning = (
    <p className="field-hint komoju-key-warning">
      KOMOJU has no restricted key. The secret key has full access to your
      KOMOJU account. Pantry passes it to Kiji Checkout, which keeps it sealed,
      and never shows it again.
    </p>
  );
  if (account !== null && !replacing)
    return (
      <div className="komoju-account">
        <dl className="integration-account-details komoju-account-details">
          <div>
            <dt>Mode</dt>
            <dd>{account.environment === "production" ? "Live" : "Test"}</dd>
          </div>
          <div>
            <dt>Methods</dt>
            <dd>{methodsText(account.methods)}</dd>
          </div>
          <div>
            <dt>Voucher and bank transfer days</dt>
            <dd>
              {account.offlinePaymentDays}{" "}
              {account.offlinePaymentDays === 1 ? "day" : "days"}
            </dd>
          </div>
          <div>
            <dt>Webhook URL</dt>
            <dd>
              <code className="komoju-webhook-url">{account.webhookUrl}</code>
            </dd>
          </div>
        </dl>
        <p className="field-hint">
          In KOMOJU's dashboard, add a webhook with this URL and the webhook
          secret that you entered here. KOMOJU then tells Kiji Checkout when a
          customer pays.
        </p>
        {keyWarning}
        <div className="komoju-account-actions">
          <Button
            variant="secondary"
            onClick={() => {
              void copyText(account.webhookUrl).then(setCopied);
            }}
          >
            {copied ? "Copied" : "Copy webhook URL"}
          </Button>
          <Button
            variant="secondary"
            onClick={() => {
              setForm(emptyForm(account));
              setFailure(null);
              setReplacing(true);
            }}
          >
            Replace keys
          </Button>
        </div>
        {failureText}
      </div>
    );
  return (
    <>
      <p className="field-hint">
        KOMOJU takes konbini, bank transfer, Pay-easy and Japanese app payments
        for the shop's online orders. Enter the keys of your own KOMOJU account.
      </p>
      {keyWarning}
      {accounts === null ? null : (
        <form
          className="komoju-connect"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
          aria-label={replacing ? "Replace KOMOJU keys" : "Connect KOMOJU"}
        >
          <label>
            <span>Publishable key</span>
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
            <span>Secret key</span>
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
            <span>Webhook secret</span>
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
            <legend>Methods that customers can use</legend>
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
                <span>{PAYMENT_METHOD_LABELS[method]}</span>
              </label>
            ))}
          </fieldset>
          <label>
            <span>Days to pay a voucher or a bank transfer</span>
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
            <small id="komoju-days-hint">
              From 1 to 30. A pickup order gets fewer days when its pickup is
              sooner.
            </small>
          </label>
          <div className="komoju-account-actions">
            <Button
              type="submit"
              variant="primary"
              disabled={busy || form.methods.length === 0}
            >
              {replacing ? "Save new keys" : "Connect KOMOJU"}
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
                Cancel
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

function methodsText(methods: readonly string[]): string {
  return methods
    .map((method) =>
      isPaymentMethod(method) ? PAYMENT_METHOD_LABELS[method] : method,
    )
    .join(", ");
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
