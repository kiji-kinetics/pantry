import type { ModelRoute } from "@kiji-kinetics/contracts";
import type {
  MailAccountCondition,
  MailRetention,
} from "@kiji-kinetics/control-api";
import {
  PACKAGED_PI_OPENAI_MODEL,
  platformPiModelName,
  type ZeroRetentionPlatformPiModel,
} from "@kiji-kinetics/agent/actors/pi-model-transport";
import {
  DEFAULT_ORGANISATION_ANTHROPIC_MODEL,
  DEFAULT_ORGANISATION_GOOGLE_MODEL,
  directModelName,
  type OrganisationAnthropicModel,
  type OrganisationCodexModel,
  type OrganisationGoogleModel,
} from "@kiji-kinetics/agent/models/catalog";

/**
 * Kiji's review of one model route for Gmail content.
 *
 * Gmail's restricted scopes fall under Google's Limited Use rules: the mail
 * goes to a model only to answer it, and nobody trains a model on it. Kiji
 * reads the terms of each route one time here, before an owner can accept
 * it: the provider trains on no prompt, and it keeps a prompt only for its
 * abuse checks and for a time that the review states. The consent shows
 * that time and names the terms.
 *
 * An owner or admin accepts one review with the checkbox beside Turn on.
 * The acceptance copies the review into `gmail_inference_eligibility`, and
 * each dispatch checks the row against this list again: a model that leaves
 * the list, new terms, or the end of the review stops new mail until a
 * person accepts again. Renew a review before `reviewExpiresAt`: read the
 * terms again, check the routing, and move both dates
 * (docs/runbooks/gmail-mailboxes.md, "Model review").
 */
export type GmailModelReview = Readonly<{
  route: ReviewedRoute;
  /** The model's name, as a person reads it. */
  name: string;
  /** The terms that the review read. The consent names them. */
  evidenceReference: string;
  /** Who reviewed the route. */
  evidenceOwner: string;
  /** Who receives the content of new mail, as a person reads it. */
  disclosedRecipients: string;
  /** What the content is for. Nothing else may use it. */
  permittedPurpose: "email_processing";
  retention: MailRetention;
  accountCondition: MailAccountCondition | null;
  /** What the terms say, in one sentence. The runbook repeats it. */
  finding: string;
  reviewedAt: number;
  reviewExpiresAt: number;
}>;

type ReviewedRoute =
  | Readonly<{
      /**
       * Pantry's paid route through OpenRouter. Its reviews name OpenRouter's
       * zero data retention, so the type takes only a model whose every
       * request asks for it (`pi-model-transport.ts`).
       */
      keySource: "platform";
      provider: "openai-compatible";
      model: ZeroRetentionPlatformPiModel;
    }>
  | OwnKeyRoute;

/**
 * An Organisation's own API key. Mail runs on the default model of the
 * provider (`API_KEY_DEFAULT_MODEL` of the model route), so each provider
 * has one review.
 */
type OwnKeyRoute = Readonly<
  { keySource: "organisation_byo" } & (
    | { provider: "openai"; model: OrganisationCodexModel }
    | { provider: "anthropic"; model: OrganisationAnthropicModel }
    | { provider: "google"; model: OrganisationGoogleModel }
  )
>;

const OPENROUTER_ZERO_RETENTION_TERMS =
  "https://openrouter.ai/docs/guides/features/zdr";
const REVIEWER = "Kiji";
const PAID_ROUTE_REVIEW = {
  reviewedAt: Date.UTC(2026, 10, 22),
  /** Ninety days after the review. */
  reviewExpiresAt: Date.UTC(2027, 1, 20),
};
const OWN_KEY_REVIEW = {
  reviewedAt: Date.UTC(2026, 11, 24),
  /** Ninety days after the review. */
  reviewExpiresAt: Date.UTC(2027, 2, 24),
};

/**
 * The reviewed routes. These routes are not on the list:
 *
 * - Qwen3.7 Flash on the paid route: its one OpenRouter endpoint (Alibaba)
 *   states no time after which it deletes a prompt, so the consent has no
 *   time to show.
 * - Mistral 5 Flash on the paid route: only the evals of Pantry use it.
 * - A ChatGPT sign-in or a Claude account: the person chooses model training
 *   in the settings of that account. The API terms of the same provider
 *   exclude it, so the shop uses an API key for mail.
 */
export const GMAIL_MODEL_REVIEWS: readonly GmailModelReview[] = [
  paidRouteReview("google/gemini-4-hydrogen", {
    disclosedRecipients: "OpenRouter and Google Vertex AI",
    retention: { everyDays: 0, flaggedDays: 90 },
    finding:
      "Only Google Vertex AI serves the model under OpenRouter's zero data " +
      "retention, and it trains on no prompt. Its Safety Retention keeps " +
      "only a prompt that Google's safety check flags, for up to 90 days, " +
      "for abuse checks.",
  }),
  paidRouteReview("moonshotai/kimi-k3", {
    disclosedRecipients:
      "OpenRouter and one zero-retention host that OpenRouter chooses",
    retention: { everyDays: 0, flaggedDays: 0 },
    finding:
      "Only hosts under OpenRouter's zero data retention serve the model. " +
      "They train on no prompt and keep no prompt after the answer.",
  }),
  ownKeyReview(
    {
      keySource: "organisation_byo",
      provider: "openai",
      model: PACKAGED_PI_OPENAI_MODEL,
    },
    {
      evidenceReference:
        "https://developers.openai.com/api/docs/guides/your-data",
      disclosedRecipients: "OpenAI",
      retention: { everyDays: 30, flaggedDays: 30 },
      accountCondition: "data_sharing_off",
      finding:
        "The OpenAI API trains on no prompt unless the account shares its " +
        "data with OpenAI. It keeps each prompt for up to 30 days, for " +
        "abuse checks.",
    },
  ),
  ownKeyReview(
    {
      keySource: "organisation_byo",
      provider: "anthropic",
      model: DEFAULT_ORGANISATION_ANTHROPIC_MODEL,
    },
    {
      evidenceReference:
        "https://privacy.claude.com/en/articles/7996866-how-long-do-you-store-my-organization-s-data",
      disclosedRecipients: "Anthropic",
      retention: { everyDays: 30, flaggedDays: 730 },
      accountCondition: null,
      finding:
        "The Anthropic API trains on no prompt under its commercial terms. " +
        "It deletes each prompt within 30 days, and keeps one that breaks " +
        "its usage policy for up to 2 years.",
    },
  ),
  ownKeyReview(
    {
      keySource: "organisation_byo",
      provider: "google",
      model: DEFAULT_ORGANISATION_GOOGLE_MODEL,
    },
    {
      evidenceReference: "https://ai.google.dev/gemini-api/terms",
      disclosedRecipients: "Google",
      retention: { everyDays: 55, flaggedDays: 55 },
      accountCondition: "billing_on",
      finding:
        "The Gemini API trains on no prompt of a project with billing on. " +
        "It keeps each prompt for 55 days, for abuse checks. Google uses " +
        "the prompts of a project without billing for its products.",
    },
  ),
];

function paidRouteReview(
  model: ZeroRetentionPlatformPiModel,
  terms: Pick<
    GmailModelReview,
    "disclosedRecipients" | "retention" | "finding"
  >,
): GmailModelReview {
  return {
    route: { keySource: "platform", provider: "openai-compatible", model },
    name: platformPiModelName(model),
    evidenceReference: OPENROUTER_ZERO_RETENTION_TERMS,
    evidenceOwner: REVIEWER,
    permittedPurpose: "email_processing",
    accountCondition: null,
    ...terms,
    ...PAID_ROUTE_REVIEW,
  };
}

function ownKeyReview(
  route: OwnKeyRoute,
  terms: Pick<
    GmailModelReview,
    | "evidenceReference"
    | "disclosedRecipients"
    | "retention"
    | "accountCondition"
    | "finding"
  >,
): GmailModelReview {
  return {
    route,
    name: directModelName(route.model),
    evidenceOwner: REVIEWER,
    permittedPurpose: "email_processing",
    ...terms,
    ...OWN_KEY_REVIEW,
  };
}

/** The review that covers this exact route now, or null. */
export function findGmailModelReview(
  route: Pick<ModelRoute, "keySource" | "provider" | "model">,
  now: number,
): GmailModelReview | null {
  return (
    GMAIL_MODEL_REVIEWS.find(
      (review) =>
        review.route.keySource === route.keySource &&
        review.route.provider === route.provider &&
        review.route.model === route.model &&
        review.reviewedAt <= now &&
        now < review.reviewExpiresAt,
    ) ?? null
  );
}
