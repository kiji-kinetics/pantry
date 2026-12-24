import type { ModelRoute } from "@kiji-kinetics/contracts";
import {
  PACKAGED_PI_OPENAI_MODEL,
  platformPiModelName,
  type ZeroRetentionPlatformPiModel,
} from "@kiji-kinetics/agent/actors/pi-model-transport";
import {
  DEFAULT_ORGANISATION_ANTHROPIC_MODEL,
  DEFAULT_ORGANISATION_CODEX_MODEL,
  DEFAULT_ORGANISATION_GOOGLE_MODEL,
  directModelName,
  type OrganisationAnthropicModel,
  type OrganisationCodexModel,
  type OrganisationGoogleModel,
} from "@kiji-kinetics/agent/models/catalog";

/**
 * Supported model routes for Gmail content.
 *
 * Every connected shop provider — ChatGPT (sign-in or API key), Claude
 * (sign-in or API key), Gemini (API key), and Kiji AI — can process Gmail
 * once an owner or admin accepts sending mail to that provider with the
 * checkbox beside Turn on. Choice of provider and its terms belong to the
 * shop.
 *
 * The acceptance copies the route entry into `gmail_inference_eligibility`,
 * and each dispatch checks the row against this list again: a changed
 * provider or model stops new mail until an owner or admin confirms the new
 * provider.
 */
export type GmailModelReview = Readonly<{
  route: ReviewedRoute;
  /** The model's name, as a person reads it. */
  name: string;
  /** The provider terms URL named by the acceptance. */
  evidenceReference: string;
  /** Who registered the route entry. */
  evidenceOwner: string;
  /** Who receives the content of new mail, as a person reads it. */
  disclosedRecipients: string;
  /** What the content is for. Nothing else may use it. */
  permittedPurpose: "email_processing";
  /** Summary of who receives mail on this route. */
  finding: string;
  reviewedAt: number;
  reviewExpiresAt: number;
}>;

type ReviewedRoute =
  | Readonly<{
      keySource: "platform";
      provider: "openai-compatible";
      model: ZeroRetentionPlatformPiModel;
    }>
  | DirectAccountRoute;

/**
 * A shop's own connected AI account (API key or subscription sign-in).
 * Mail runs on the default model of the chosen source.
 */
type DirectAccountRoute = Readonly<
  | {
      keySource: "organisation_byo";
      provider: "openai";
      model: OrganisationCodexModel;
    }
  | {
      keySource: "organisation_byo";
      provider: "anthropic";
      model: OrganisationAnthropicModel;
    }
  | {
      keySource: "organisation_byo";
      provider: "google";
      model: OrganisationGoogleModel;
    }
  | {
      keySource: "organisation_subscription";
      provider: "openai";
      model: OrganisationCodexModel;
    }
  | {
      keySource: "organisation_oauth";
      provider: "anthropic";
      model: OrganisationAnthropicModel;
    }
>;

// Kept unchanged until Part 2 replaces OpenRouter so existing Kiji AI consent rows stay valid.
const OPENROUTER_TERMS = "https://openrouter.ai/docs/guides/features/zdr";
const CLOUDFLARE_TERMS = "https://www.cloudflare.com/terms/";
const OPENAI_API_TERMS = "https://openai.com/policies/business-terms";
const OPENAI_CHATGPT_TERMS = "https://openai.com/policies/terms-of-use";
const ANTHROPIC_API_TERMS = "https://www.anthropic.com/legal/commercial-terms";
const ANTHROPIC_CONSUMER_TERMS =
  "https://www.anthropic.com/legal/consumer-terms";
const GOOGLE_GEMINI_TERMS = "https://ai.google.dev/gemini-api/terms";

const REVIEWER = "Kiji";
const PAID_ROUTE_REVIEW = {
  reviewedAt: Date.UTC(2026, 10, 22),
  reviewExpiresAt: Date.UTC(2027, 1, 20),
};
const SHOP_ACCOUNT_REVIEW = {
  reviewedAt: Date.UTC(2026, 11, 24),
  reviewExpiresAt: Date.UTC(2027, 11, 24),
};

export const GMAIL_MODEL_REVIEWS: readonly GmailModelReview[] = [
  paidRouteReview("google/gemini-4-hydrogen", {
    disclosedRecipients: "OpenRouter and Google Vertex AI",
    finding: "Mail is sent to Gemini 4 Hydrogen through OpenRouter and Google Vertex AI.",
  }),
  paidRouteReview("moonshotai/kimi-k3", {
    disclosedRecipients: "OpenRouter",
    finding: "Mail is sent to Kimi K3 through OpenRouter.",
  }),
  paidRouteReview("@cf/google/gemma-4-26b-a4b-it", {
    evidenceReference: CLOUDFLARE_TERMS,
    disclosedRecipients: "Cloudflare Workers AI",
    finding: "Mail is sent to Gemma 4 26B through Cloudflare Workers AI.",
  }),
  shopAccountReview(
    {
      keySource: "organisation_byo",
      provider: "openai",
      model: PACKAGED_PI_OPENAI_MODEL,
    },
    {
      evidenceReference: OPENAI_API_TERMS,
      disclosedRecipients: "OpenAI",
      finding: "Mail is sent to OpenAI through the shop's OpenAI API key.",
    },
  ),
  shopAccountReview(
    {
      keySource: "organisation_subscription",
      provider: "openai",
      model: DEFAULT_ORGANISATION_CODEX_MODEL,
    },
    {
      evidenceReference: OPENAI_CHATGPT_TERMS,
      disclosedRecipients: "OpenAI",
      finding: "Mail is sent to OpenAI through the shop's ChatGPT sign-in.",
    },
  ),
  shopAccountReview(
    {
      keySource: "organisation_byo",
      provider: "anthropic",
      model: DEFAULT_ORGANISATION_ANTHROPIC_MODEL,
    },
    {
      evidenceReference: ANTHROPIC_API_TERMS,
      disclosedRecipients: "Anthropic",
      finding: "Mail is sent to Anthropic through the shop's Anthropic API key.",
    },
  ),
  shopAccountReview(
    {
      keySource: "organisation_oauth",
      provider: "anthropic",
      model: DEFAULT_ORGANISATION_ANTHROPIC_MODEL,
    },
    {
      evidenceReference: ANTHROPIC_CONSUMER_TERMS,
      disclosedRecipients: "Anthropic",
      finding: "Mail is sent to Anthropic through the shop's Claude sign-in.",
    },
  ),
  shopAccountReview(
    {
      keySource: "organisation_byo",
      provider: "google",
      model: DEFAULT_ORGANISATION_GOOGLE_MODEL,
    },
    {
      evidenceReference: GOOGLE_GEMINI_TERMS,
      disclosedRecipients: "Google",
      finding: "Mail is sent to Google through the shop's Gemini API key.",
    },
  ),
];

function paidRouteReview(
  model: ZeroRetentionPlatformPiModel,
  terms: Pick<GmailModelReview, "disclosedRecipients" | "finding"> & {
    readonly evidenceReference?: string;
  },
): GmailModelReview {
  return {
    route: { keySource: "platform", provider: "openai-compatible", model },
    name: platformPiModelName(model),
    evidenceReference: terms.evidenceReference ?? OPENROUTER_TERMS,
    evidenceOwner: REVIEWER,
    permittedPurpose: "email_processing",
    disclosedRecipients: terms.disclosedRecipients,
    finding: terms.finding,
    ...PAID_ROUTE_REVIEW,
  };
}

function shopAccountReview(
  route: DirectAccountRoute,
  terms: Pick<
    GmailModelReview,
    "evidenceReference" | "disclosedRecipients" | "finding"
  >,
): GmailModelReview {
  return {
    route,
    name: directModelName(route.model),
    evidenceOwner: REVIEWER,
    permittedPurpose: "email_processing",
    ...terms,
    ...SHOP_ACCOUNT_REVIEW,
  };
}

/** The route entry that covers this exact route now, or null. */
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
