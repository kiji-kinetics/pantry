// Plan 98 Slice 2: a merchant connects its own KOMOJU account, with a fake
// KOMOJU that only answers and records calls (`fake-komoju.ts`). The admin
// route refuses swapped keys, a live key with a test key, and a method that
// KOMOJU does not run. No answer holds the secret key or the webhook secret.
// The answer has the webhook URL that the merchant enters in KOMOJU's
// dashboard, and Pantry's reader of the payment accounts reads it.
//
// Set KOMOJU_CONNECT_ARTIFACT_DIR to keep the evidence; it repeats byte for
// byte.
import { expect, it } from "vitest";

import { FakeKomoju } from "./fake-komoju.ts";
import {
  BASE_URL,
  NOW,
  merchantId,
  required,
  startBackend,
  writeEvidence,
  type Evidence,
} from "./journey-support.ts";
import { BINDING, admin } from "./komoju-desk.ts";

const SECRET = "sk_test_connect_secret";
const WEBHOOK_SECRET = "connect_webhook_secret";

it(
  "connects a KOMOJU account and never answers with its secrets",
  { timeout: 60_000 },
  async () => {
    const komoju = new FakeKomoju(() => NOW);
    const backend = await startBackend({ komoju: { fetch: komoju.fetch } });
    const evidence: Evidence = {};
    const answers: string[] = [];
    const put = async (body: Record<string, unknown>) => {
      const answer = await admin(backend, "PUT", "payment-accounts/komoju", {
        paymentProviderBindingId: BINDING,
        webhookSecret: WEBHOOK_SECRET,
        methods: ["card", "konbini"],
        ...body,
      });
      answers.push(JSON.stringify(answer.body));
      return answer;
    };
    try {
      const swapped = await put({
        publishableKey: SECRET,
        secretKey: "pk_test_connect_public",
      });
      expect(swapped).toEqual({
        status: 422,
        body: {
          message:
            "The KOMOJU publishable key and secret key are in the wrong fields",
        },
      });
      const mixed = await put({
        publishableKey: "pk_live_connect_public",
        secretKey: SECRET,
      });
      expect(mixed).toEqual({
        status: 422,
        body: {
          message:
            "The KOMOJU keys are not of the same mode: one is live and one is test",
        },
      });
      const unknown = await put({
        publishableKey: "pk_test_connect_public",
        secretKey: SECRET,
        methods: ["card", "bitcoin"],
      });
      expect(unknown.status).toBe(422);
      expect(unknown.body).toMatchObject({
        message: expect.stringContaining(
          "methods must name each KOMOJU method once",
        ),
      });
      const twice = await put({
        publishableKey: "pk_test_connect_public",
        secretKey: SECRET,
        methods: ["card", "card"],
      });
      expect(twice.status).toBe(422);
      const days = await put({
        publishableKey: "pk_test_connect_public",
        secretKey: SECRET,
        offlinePaymentDays: 31,
      });
      expect(days.status).toBe(422);
      evidence.refused = {
        swapped: swapped.status,
        mixed: mixed.status,
        unknownMethod: unknown.status,
        repeatedMethod: twice.status,
        offlinePaymentDays31: days.status,
      };

      const connected = await put({
        publishableKey: "pk_test_connect_public",
        secretKey: SECRET,
        offlinePaymentDays: 5,
      });
      const account = {
        provider: "komoju",
        paymentProviderBindingId: BINDING,
        environment: "development",
        publishableKey: "pk_test_connect_public",
        methods: ["card", "konbini"],
        offlinePaymentDays: 5,
        country: "JP",
        currency: "JPY",
        state: "active",
        webhookUrl: `${BASE_URL}/v1/providers/komoju/webhooks/${merchantId}/${BINDING}`,
        updatedAt: NOW,
      };
      expect(connected).toEqual({ status: 200, body: account });

      // The list holds the account; Pantry's typed reader of the accounts
      // reads it too.
      const listed = await admin(backend, "GET", "payment-accounts");
      answers.push(JSON.stringify(listed.body));
      expect(listed).toEqual({ status: 200, body: { accounts: [account] } });
      const read = await required(
        backend.admin.listPaymentAccounts(merchantId),
      );
      expect(read.accounts).toEqual([account]);

      // No answer holds a secret, and nothing was sent to KOMOJU.
      for (const answer of answers) {
        expect(answer).not.toContain(SECRET);
        expect(answer).not.toContain(WEBHOOK_SECRET);
      }
      expect(komoju.calls).toEqual([]);
      evidence.connected = { account, answersWithSecret: 0, komojuCalls: 0 };
      writeEvidence("KOMOJU_CONNECT_ARTIFACT_DIR", "komoju-connect", evidence);
    } finally {
      backend.close();
    }
  },
);
