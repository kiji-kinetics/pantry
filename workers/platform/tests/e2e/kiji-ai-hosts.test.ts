// Kiji AI runs on Google Vertex AI (default) and Cloudflare Workers AI (cheap
// models) as an internal host detail of the Kiji AI provider, with zero
// OpenRouter traffic when configured (FND-04). The classifier layer also
// supports `gemini-decision-2` on Vertex AI beside TypeSafe Jev (ORG-02).
import { env } from "cloudflare:workers";
import { http, HttpResponse } from "msw";
import { expect, it, type TestContext } from "vitest";
import { isRecord } from "@kiji-kinetics/std";
import { createEmbeddedHarnessModelRouteLease } from "@kiji-kinetics/agent/actors/session/model-route";
import {
  resolvePantryPlatformModelRoute,
  resolvePlatformInferenceHost,
} from "@kiji-kinetics/agent/models/route";
import { modelProviderFetch } from "@kiji-kinetics/agent/model-exit/provider-fetch";
import { resolveTypeSafeCredential } from "@kiji-kinetics/agent/typesafe/authority";
import { JevScreenRelevanceRequest } from "@kiji-kinetics/area-integrations/server/jev-features/screen-relevance-jev";
import { JevMailRequest } from "@kiji-kinetics/area-inbox/server/mail-inbox/jev";
import { emptyFlowLabel } from "@kiji-kinetics/authority/policy/information-flow/labels";
import { modelCostMicrousd } from "@kiji-kinetics/area-billing/server/prices/model-prices";
import { parseSessionId } from "@kiji-kinetics/kernel/ids";
import { requireOrganisationExecutionScope } from "../organisation-execution-fixture";
import { TEST_MODEL_USE_SOURCE } from "../fixtures/plan25-turn";
import { MODEL_EXIT_EGRESS_HEADER } from "./model-exit-network";
import { network } from "./network";
import { RecordingBoundary, runSdkTurn, sdkInput } from "./pi-sdk-support";
import {
  installSlackActorFixture,
  ORGANISATION_ID,
} from "./slack-journey-support";

const VERTEX_KEY = "AQ.vertex-e2e-kiji-ai-key-000000000001";
const GEMINI_KEY = "AIzaSyGeminiE2eKijiAiKey000000000001";
const CF_ACCOUNT_ID = "cf_account_e2e_0001";
const CF_TOKEN = "cf_workers_ai_token_e2e_000000000001";

it(
  "routes Kiji AI to Google Vertex AI, Gemini Developer API, and Cloudflare Workers AI, and runs gemini-decision-2 classifier on Vertex AI or Gemini API with zero OpenRouter or TypeSafe calls",
  { timeout: 120_000 },
  kijiAiHostsJourney,
);

async function kijiAiHostsJourney({ task }: TestContext): Promise<void> {
  await installSlackActorFixture();
  const scope = await requireOrganisationExecutionScope(env, ORGANISATION_ID);

  const openRouterRequests: string[] = [];
  const typeSafeRequests: string[] = [];
  const vertexChatRequests: Array<{
    url: string;
    apiKey: string | null;
    viaExit: boolean;
  }> = [];
  const geminiChatRequests: Array<{
    url: string;
    apiKey: string | null;
    viaExit: boolean;
  }> = [];
  const cfChatRequests: Array<{
    url: string;
    auth: string | null;
    model: unknown;
  }> = [];
  const vertexDecisionRequests: Array<{
    url: string;
    apiKey: string | null;
    viaExit: boolean;
    body: unknown;
  }> = [];
  const geminiDecisionRequests: Array<{
    url: string;
    apiKey: string | null;
    viaExit: boolean;
    body: unknown;
  }> = [];

  network.use(
    http.post("https://openrouter.ai/api/v1/chat/completions", ({ request }) => {
      openRouterRequests.push(request.url);
      return HttpResponse.json({ error: "unexpected_openrouter" }, { status: 500 });
    }),
    http.post("https://api.typesafe.ai/v1/systemone", ({ request }) => {
      typeSafeRequests.push(request.url);
      return HttpResponse.json({ error: "unexpected_typesafe" }, { status: 500 });
    }),
    http.post(
      "https://aiplatform.googleapis.com/v1/publishers/google/models/gemini-4-hydrogen:streamGenerateContent",
      ({ request }) => {
        vertexChatRequests.push({
          url: request.url,
          apiKey: request.headers.get("x-goog-api-key"),
          viaExit: request.headers.has(MODEL_EXIT_EGRESS_HEADER),
        });
        const chunk = {
          candidates: [
            {
              content: {
                role: "model",
                parts: [{ text: "VERTEX_KIJI_AI_READY" }],
              },
              finishReason: "STOP",
            },
          ],
          usageMetadata: {
            promptTokenCount: 120,
            candidatesTokenCount: 15,
            totalTokenCount: 135,
          },
          modelVersion: "gemini-4-hydrogen",
        };
        return new HttpResponse(`data: ${JSON.stringify(chunk)}\n\n`, {
          headers: { "content-type": "text/event-stream" },
        });
      },
    ),
    http.post(
      `https://api.cloudflare.com/client/v4/accounts/${CF_ACCOUNT_ID}/ai/v1/chat/completions`,
      async ({ request }) => {
        const body: unknown = await request.json();
        cfChatRequests.push({
          url: request.url,
          auth: request.headers.get("authorization"),
          model: isRecord(body) ? body.model : null,
        });
        const chunks = [
          {
            id: "chatcmpl_cf_1",
            object: "chat.completion.chunk",
            created: 1_798_099_000,
            model: "@cf/google/gemma-4-26b-a4b-it",
            choices: [
              {
                index: 0,
                delta: { role: "assistant", content: "CF_WORKERS_AI_READY" },
                finish_reason: null,
              },
            ],
          },
          {
            id: "chatcmpl_cf_1",
            object: "chat.completion.chunk",
            created: 1_798_099_000,
            model: "@cf/google/gemma-4-26b-a4b-it",
            choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
            usage: {
              prompt_tokens: 200,
              completion_tokens: 25,
              total_tokens: 225,
            },
          },
        ];
        const sse = `${chunks.map((c) => `data: ${JSON.stringify(c)}\n\n`).join("")}data: [DONE]\n\n`;
        return new HttpResponse(sse, {
          headers: { "content-type": "text/event-stream" },
        });
      },
    ),
    http.post(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-4-hydrogen:streamGenerateContent",
      ({ request }) => {
        geminiChatRequests.push({
          url: request.url,
          apiKey: request.headers.get("x-goog-api-key"),
          viaExit: request.headers.has(MODEL_EXIT_EGRESS_HEADER),
        });
        const chunk = {
          candidates: [
            {
              content: {
                role: "model",
                parts: [{ text: "GEMINI_API_KIJI_AI_READY" }],
              },
              finishReason: "STOP",
            },
          ],
          usageMetadata: {
            promptTokenCount: 110,
            candidatesTokenCount: 12,
            totalTokenCount: 122,
          },
          modelVersion: "gemini-4-hydrogen",
        };
        return new HttpResponse(`data: ${JSON.stringify(chunk)}\n\n`, {
          headers: { "content-type": "text/event-stream" },
        });
      },
    ),
    http.post(
      "https://generativelanguage.googleapis.com/v1beta/decisions",
      async ({ request }) => {
        const body: unknown = await request.json();
        geminiDecisionRequests.push({
          url: request.url,
          apiKey: request.headers.get("x-goog-api-key"),
          viaExit: request.headers.has(MODEL_EXIT_EGRESS_HEADER),
          body,
        });
        return HttpResponse.json({
          model: "gemini-decision-2",
          answers: {
            about_screen: { type: "noul", noul: 0.88, confidence: 0.88 },
            fits_chat: { type: "noul", noul: 0.88, confidence: 0.88 },
          },
          usageMetadata: {
            promptTokenCount: 500,
            candidatesTokenCount: 0,
            totalTokenCount: 500,
          },
        });
      },
    ),
    http.post(
      "https://aiplatform.googleapis.com/v1beta1/decisions",
      async ({ request }) => {
        const body: unknown = await request.json();
        vertexDecisionRequests.push({
          url: request.url,
          apiKey: request.headers.get("x-goog-api-key"),
          viaExit: request.headers.has(MODEL_EXIT_EGRESS_HEADER),
          body,
        });
        const questions =
          isRecord(body) && isRecord(body.questions) ? body.questions : {};
        const answers: Record<string, unknown> = {};
        for (const [key, q] of Object.entries(questions)) {
          if (isRecord(q) && q.type === "noul") {
            answers[key] = { type: "noul", noul: 0.91, confidence: 0.91 };
          } else {
            answers[key] = {
              type: "choice",
              choice: "matched",
              probabilities: { matched: 0.94, not_matched: 0.04, needs_review: 0.02 },
              confidence: 0.94,
            };
          }
        }
        return HttpResponse.json({
          model: "gemini-decision-2",
          answers,
          usageMetadata: {
            promptTokenCount: 1_000,
            candidatesTokenCount: 0,
            totalTokenCount: 1_000,
          },
        });
      },
    ),
  );

  // 1. Kiji AI on Google Vertex AI (default model `google/gemini-4-hydrogen`).
  const vertexEnv = {
    ...env,
    VERTEX_API_KEY: VERTEX_KEY,
    OPENROUTER_API_KEY: "",
    PANTRY_PLATFORM_PI_MODEL: undefined,
  };
  const vertexRoute = resolvePantryPlatformModelRoute(vertexEnv);
  expect(vertexRoute).toEqual({
    ok: true,
    value: {
      keySource: "platform",
      provider: "openai-compatible",
      model: "google/gemini-4-hydrogen",
    },
  });
  expect(
    resolvePlatformInferenceHost(vertexEnv, "google/gemini-4-hydrogen"),
  ).toBe("google_vertex");
  if (!vertexRoute.ok) throw new Error("Vertex route failed");

  const vertexBoundary = new RecordingBoundary();
  const vertexBase = sdkInput(vertexBoundary, [], "direct");
  const vertexSessionId = parseSessionId(vertexBase.sessionId);
  if (!vertexSessionId.ok) throw new Error(vertexSessionId.error.code);
  const vertexLease = await createEmbeddedHarnessModelRouteLease({
    env: vertexEnv,
    scope,
    sessionId: vertexSessionId.value,
    modelRoute: vertexRoute.value,
    source: TEST_MODEL_USE_SOURCE,
  });
  if (!vertexLease.ok) throw new Error(vertexLease.error.code);
  const vertexResult = await runSdkTurn(
    {
      ...vertexBase,
      model: vertexRoute.value.model,
      modelRouteLease: vertexLease.value,
    },
    "Return VERTEX_KIJI_AI_READY.",
  );
  expect(vertexResult.finalMessage).toBe("VERTEX_KIJI_AI_READY");
  expect(vertexChatRequests).toHaveLength(1);
  expect(vertexChatRequests[0]).toMatchObject({
    apiKey: VERTEX_KEY,
    viaExit: true,
  });

  // 1b. Kiji AI on Google Gemini Developer API when `GEMINI_API_KEY` is set without `VERTEX_API_KEY`.
  const geminiEnv = {
    ...env,
    VERTEX_API_KEY: "",
    GEMINI_API_KEY: GEMINI_KEY,
    OPENROUTER_API_KEY: "",
    PANTRY_PLATFORM_PI_MODEL: undefined,
  };
  const geminiRoute = resolvePantryPlatformModelRoute(geminiEnv);
  expect(geminiRoute).toEqual({
    ok: true,
    value: {
      keySource: "platform",
      provider: "openai-compatible",
      model: "google/gemini-4-hydrogen",
    },
  });
  expect(
    resolvePlatformInferenceHost(geminiEnv, "google/gemini-4-hydrogen"),
  ).toBe("google_gemini");
  if (!geminiRoute.ok) throw new Error("Gemini API route failed");

  const geminiBoundary = new RecordingBoundary();
  const geminiBase = sdkInput(geminiBoundary, [], "direct");
  const geminiSessionId = parseSessionId(geminiBase.sessionId);
  if (!geminiSessionId.ok) throw new Error(geminiSessionId.error.code);
  const geminiLease = await createEmbeddedHarnessModelRouteLease({
    env: geminiEnv,
    scope,
    sessionId: geminiSessionId.value,
    modelRoute: geminiRoute.value,
    source: TEST_MODEL_USE_SOURCE,
  });
  if (!geminiLease.ok) throw new Error(geminiLease.error.code);
  const geminiResult = await runSdkTurn(
    {
      ...geminiBase,
      model: geminiRoute.value.model,
      modelRouteLease: geminiLease.value,
    },
    "Return GEMINI_API_KIJI_AI_READY.",
  );
  expect(geminiResult.finalMessage).toBe("GEMINI_API_KIJI_AI_READY");
  expect(geminiChatRequests).toHaveLength(1);
  expect(geminiChatRequests[0]).toMatchObject({
    apiKey: GEMINI_KEY,
    viaExit: true,
  });

  // 2. Kiji AI on Cloudflare Workers AI (`@cf/google/gemma-4-26b-a4b-it`).
  const cfEnv = {
    ...env,
    CLOUDFLARE_ACCOUNT_ID: CF_ACCOUNT_ID,
    CLOUDFLARE_WORKERS_AI_TOKEN: CF_TOKEN,
    PANTRY_PLATFORM_PI_MODEL: "@cf/google/gemma-4-26b-a4b-it",
    OPENROUTER_API_KEY: "",
  };
  const cfRoute = resolvePantryPlatformModelRoute(cfEnv);
  expect(cfRoute).toEqual({
    ok: true,
    value: {
      keySource: "platform",
      provider: "openai-compatible",
      model: "@cf/google/gemma-4-26b-a4b-it",
    },
  });
  expect(
    resolvePlatformInferenceHost(cfEnv, "@cf/google/gemma-4-26b-a4b-it"),
  ).toBe("cloudflare_workers_ai");
  if (!cfRoute.ok) throw new Error("Cloudflare Workers AI route failed");

  const cfBoundary = new RecordingBoundary();
  const cfBase = sdkInput(cfBoundary, [], "direct");
  const cfSessionId = parseSessionId(cfBase.sessionId);
  if (!cfSessionId.ok) throw new Error(cfSessionId.error.code);
  const cfLease = await createEmbeddedHarnessModelRouteLease({
    env: cfEnv,
    scope,
    sessionId: cfSessionId.value,
    modelRoute: cfRoute.value,
    source: TEST_MODEL_USE_SOURCE,
  });
  if (!cfLease.ok) throw new Error(cfLease.error.code);
  const cfResult = await runSdkTurn(
    {
      ...cfBase,
      model: cfRoute.value.model,
      modelRouteLease: cfLease.value,
    },
    "Return CF_WORKERS_AI_READY.",
  );
  expect(cfResult.finalMessage).toBe("CF_WORKERS_AI_READY");
  expect(cfChatRequests).toHaveLength(1);
  expect(cfChatRequests[0]).toMatchObject({
    auth: `Bearer ${CF_TOKEN}`,
    model: "@cf/google/gemma-4-26b-a4b-it",
  });
  expect(
    modelCostMicrousd("@cf/google/gemma-4-26b-a4b-it", {
      newInput: 200,
      cachedInput: 0,
      cacheWrite: 0,
      output: 25,
    }),
  ).toBe(28);

  // 3. Selectable `gemini-decision-2` classifier backend on Vertex AI.
  const emptySql = {
    exec: () => ({ toArray: () => [] }),
  } as unknown as SqlStorage;
  const classifierCredential = await resolveTypeSafeCredential({
    sql: emptySql,
    db: scope.database,
    keys: {
      ...env,
      PANTRY_CLASSIFIER_BACKEND: "gemini-decision-2",
      VERTEX_API_KEY: VERTEX_KEY,
      TYPESAFE_API_KEY: "",
    },
    organisationId: scope.organisationId,
  });
  expect(classifierCredential).toEqual({
    provider: "typesafe",
    backend: "google_vertex",
    apiKey: VERTEX_KEY,
    authority: { kind: "pantry_platform" },
  });
  if (classifierCredential === null)
    throw new Error("Missing classifier credential");

  const label = await emptyFlowLabel();
  const relevancePrepared = await JevScreenRelevanceRequest.prepare({
    state: {
      draft: "Update this croissant price to 480 yen.",
      chatOrigin: "Menu",
      lastAnswer: null,
      page: {
        title: "Croissant",
        area: "Cafe",
        record: "menu_item:croissant",
        sections: ["Price"],
      },
    },
    sink: {
      kind: "typesafe_system_one",
      organisationId: scope.organisationId,
      purpose: "screen_relevance",
      model: "jev-1.13.0",
      funding: { kind: "pantry_platform" },
      processing: { kind: "public_fixture", fixtureRevision: 1 },
    },
    labels: [label],
  });
  if (!relevancePrepared.ok) throw new Error("Relevance prepare failed");
  const relevanceEvaluated = await relevancePrepared.value.evaluate({
    credential: classifierCredential,
    timeoutMs: 5_000,
    signal: new AbortController().signal,
    fetcher: modelProviderFetch(env),
  });
  expect(relevanceEvaluated).toEqual({
    ok: true,
    value: {
      aboutScreen: 0.91,
      fitsChat: 0.91,
      usage: {
        inputTokens: 1_000,
        outputTokens: 0,
        costMicrousd: 100, // $0.10 / 1M input tokens
      },
    },
  });

  const mailPrepared = await JevMailRequest.prepare({
    rules: [
      {
        ruleId: "rule_urgent",
        kind: "investigate_supplier_delay",
        instruction: "Supplier says a delivery is delayed.",
      },
    ],
    evidence: "Butter delivery is delayed by two hours today.",
    sink: {
      kind: "typesafe_system_one",
      organisationId: scope.organisationId,
      purpose: "mail_classification",
      model: "jev-1.13.0",
      funding: { kind: "pantry_platform" },
      processing: { kind: "public_fixture", fixtureRevision: 1 },
    },
    label,
  });
  if (!mailPrepared.ok) throw new Error("Mail prepare failed");
  const mailEvaluated = await mailPrepared.value.evaluate({
    credential: classifierCredential,
    timeoutMs: 5_000,
    signal: new AbortController().signal,
    fetcher: modelProviderFetch(env),
  });
  expect(mailEvaluated).toEqual({
    ok: true,
    value: {
      decisions: [{ ruleId: "rule_urgent", outcome: "matched" }],
      usage: {
        inputTokens: 1_000,
        outputTokens: 0,
        estimatedCostMicrousd: 100,
      },
    },
  });

  expect(vertexDecisionRequests).toHaveLength(2);
  expect(vertexDecisionRequests[0]).toMatchObject({
    apiKey: VERTEX_KEY,
    viaExit: true,
    body: { model: "gemini-decision-2" },
  });

  // 4. Selectable `gemini-decision-2` classifier backend on Gemini Developer API (no Vertex key).
  const geminiClassifierCredential = await resolveTypeSafeCredential({
    sql: emptySql,
    db: scope.database,
    keys: {
      ...env,
      PANTRY_CLASSIFIER_BACKEND: "gemini-decision-2",
      VERTEX_API_KEY: "",
      GEMINI_API_KEY: GEMINI_KEY,
      TYPESAFE_API_KEY: "",
    },
    organisationId: scope.organisationId,
  });
  expect(geminiClassifierCredential).toEqual({
    provider: "typesafe",
    backend: "google_gemini",
    apiKey: GEMINI_KEY,
    authority: { kind: "pantry_platform" },
  });
  if (geminiClassifierCredential === null)
    throw new Error("Missing Gemini API classifier credential");
  const geminiRelevanceEvaluated = await relevancePrepared.value.evaluate({
    credential: geminiClassifierCredential,
    timeoutMs: 5_000,
    signal: new AbortController().signal,
    fetcher: modelProviderFetch(env),
  });
  expect(geminiRelevanceEvaluated).toEqual({
    ok: true,
    value: {
      aboutScreen: 0.88,
      fitsChat: 0.88,
      usage: {
        inputTokens: 500,
        outputTokens: 0,
        costMicrousd: 50,
      },
    },
  });
  expect(geminiDecisionRequests).toHaveLength(1);
  expect(geminiDecisionRequests[0]).toMatchObject({
    apiKey: GEMINI_KEY,
    viaExit: true,
    body: { model: "gemini-decision-2" },
  });
  expect(openRouterRequests).toEqual([]);
  expect(typeSafeRequests).toEqual([]);

  Object.assign(task.meta, {
    kijiAiHosts: {
      vertexChatRequests: vertexChatRequests.length,
      geminiChatRequests: geminiChatRequests.length,
      cfChatRequests: cfChatRequests.length,
      vertexDecisionRequests: vertexDecisionRequests.length,
      geminiDecisionRequests: geminiDecisionRequests.length,
      openRouterRequests: openRouterRequests.length,
      typeSafeRequests: typeSafeRequests.length,
    },
  });
}
