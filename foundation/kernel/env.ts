import type { Language } from "@kiji-kinetics/std/language";

import type { GlobalDatabase } from "./database-handles";

export interface Env {
  AI?: Readonly<{
    run(
      model: "@cf/openai/whisper-large-v3-turbo",
      inputs: Readonly<{
        audio: string;
        language: Language;
        vad_filter: boolean;
        initial_prompt?: string;
      }>,
    ): Promise<Readonly<{ text?: unknown; segments?: unknown }>>;
  }>;
  VOICE_DNS_API_TOKEN?: string;
  VOICE_DNS_ZONE_ID?: string;
  VOICE_DNS_ZONE_NAME?: string;
  ASSETS: Fetcher;
  BROWSER: Pick<BrowserRun, "quickAction">;
  DB: GlobalDatabase;
  ORGANISATION_DB_WNAM?: D1Database;
  ORGANISATION_DB_APAC?: D1Database;
  ORGANISATION_DB_EU?: D1Database;
  POLICY_KV: KVNamespace;
  OUTSIDE_APP_CALLS: RateLimit;
  ARCHIVE: R2Bucket;
  DATA_ENCRYPTION_ROOT: SecretsStoreSecret;
  VAULT_ROOT_V1?: SecretsStoreSecret;
  VAULT_ROOT_V2?: SecretsStoreSecret;
  PANTRY_VAULT_ACTIVE_KEY_VERSION: string;
  COMMERCE: Fetcher;
  LEDGER: Fetcher;
  MODEL_EXIT: Fetcher;
  CHATGPT_EXIT: Fetcher;
  VAULT_ONEPASSWORD: Fetcher;
  PANTRY_OAUTH_CALLBACK_ORIGIN?: string;
  PANTRY_PROVIDER_INGRESS_ORIGIN?: string;
  PANTRY_PUBLIC_ORIGIN: string;
  PANTRY_ORGANISATION_PLACEMENT_PROFILE: string;
  PANTRY_DEPLOYMENT_PROFILE?: string;
  PANTRY_TEST_ORGANISATION_OWNERS?: string;
  PANTRY_FAULT_INJECTION_TOKEN?: string;
  PANTRY_TRACE_LINKS?: string;
  ORGANISATION_ADMIN_TOKEN?: string;
  E13_PROBE_TOKEN?: string;
  SESSION_TOKEN_SECRET?: string;
  SLACK_SIGNING_SECRET?: string;
  SLACK_APP_ID?: string;
  SLACK_CLIENT_ID?: string;
  SLACK_CLIENT_SECRET?: string;
  SLACK_OAUTH_STATE_SECRET?: string;
  SQUARE_OAUTH_ENVIRONMENT?: string;
  SQUARE_OAUTH_CLIENT_ID?: string;
  SQUARE_OAUTH_CLIENT_SECRET?: string;
  PANTRY_STRIPE_BILLING_SECRET_KEY?: string;
  PANTRY_STRIPE_BILLING_WEBHOOK_SECRET?: string;
  PANTRY_STRIPE_BILLING_PRICE_ID?: string;
  PANTRY_KIJI_AI_SALES_FROM?: string;
  GMAIL_OAUTH_CLIENT_ID?: string;
  GMAIL_OAUTH_CLIENT_SECRET?: string;
  GDRIVE_OAUTH_CLIENT_ID?: string;
  GDRIVE_OAUTH_CLIENT_SECRET?: string;
  GOOGLE_PROFILE_OAUTH_CLIENT_ID?: string;
  GOOGLE_PROFILE_OAUTH_CLIENT_SECRET?: string;
  GDRIVE_PICKER_API_KEY?: string;
  GDRIVE_PICKER_APP_ID?: string;
  GMAIL_PUBSUB_TOPIC?: string;
  GMAIL_PUBSUB_AUDIENCE?: string;
  GMAIL_PUBSUB_SERVICE_ACCOUNT?: string;
  GMAIL_PILOT_ACCOUNT_CAP?: string;
  GMAIL_PILOT_SUBMISSION_TRIGGER?: string;
  WHATSAPP_APP_ID?: string;
  WHATSAPP_APP_SECRET?: string;
  WHATSAPP_VERIFY_TOKEN?: string;
  WHATSAPP_EMBEDDED_SIGNUP_CONFIG_ID?: string;
  GOOGLE_OIDC_CLIENT_ID?: string;
  GOOGLE_OIDC_CLIENT_SECRET?: string;
  VERTEX_API_KEY?: string;
  GEMINI_API_KEY?: string;
  CLOUDFLARE_ACCOUNT_ID?: string;
  CLOUDFLARE_WORKERS_AI_TOKEN?: string;
  OPENROUTER_API_KEY?: string;
  PANTRY_CLASSIFIER_BACKEND?: string;
  TYPESAFE_API_KEY?: string;
  PANTRY_PLATFORM_PI_MODEL?: string;
  COMMERCE_BASE_URL?: string;
  COMMERCE_SERVICE_TOKEN?: string;
  LEDGER_SERVICE_TOKEN?: string;
  MARKET_SCRAPER_TOKEN?: string;
  SHOP_ORDER_PAGE_ORIGIN?: string;
}
