import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import type { Env } from "@kiji-kinetics/kernel/env";
import { runtimeFetch } from "@kiji-kinetics/kernel/runtime-fetch";
import {
  defineOperation,
  refused,
  type OperationCard,
  type OperationCardContext,
  type OperationContext,
  type OperationFact,
  type OperationRun,
  type Words,
} from "@kiji-kinetics/operations/operation";
import { Type } from "typebox";
import {
  chooseGoogleProfileLocation,
  disconnectGoogleProfile,
} from "../google-profile/page";
import {
  readGoogleProfileLink,
  type GoogleProfileLink,
} from "../google-profile/store";

/**
 * The connection to the Google Business Profile of the shop (Plan 105), as
 * operations (FND-12). The sign-in with Google stays a step of a person on
 * the page: no operation starts a connection.
 */

const LABELS = {
  location: { en: "Location on Google", ja: "Google上の店舗" },
  connection: { en: "Google profile", ja: "Googleプロフィール" },
  account: { en: "Google account", ja: "Googleアカウント" },
} as const satisfies Readonly<Record<string, Words>>;

const CONNECTED: Words = { en: "connected", ja: "接続済み" };
const NOT_CONNECTED: Words = { en: "not connected", ja: "未接続" };

const PROFILE_STEP = {
  subject: () => ({ type: "google_profile", id: null }),
  authority: {
    capability: CAPABILITY_KEYS.googleProfileChange,
    role: "admin",
    readRole: "operator",
  },
  // The card names a location and an account of Google: text from outside.
  content: {
    scope: "integrations:google-profile",
    reaches: "organisation",
    readers: "asker",
  },
  readBack: "google_profile_read",
} as const;

type StepContext = OperationCardContext<Env>;

async function readLink(
  context: StepContext,
): Promise<GoogleProfileLink | null> {
  const row = await readGoogleProfileLink(
    context.scope.database,
    context.scope.organisationId,
  );
  return row?.link ?? null;
}

type LocationRefusal = "google_profile_location_unknown";

type LocationSet = Readonly<{ location: string; changed: boolean }>;

/** The resource name of a location, as Google gives it. */
const locationName = Type.String({ pattern: "^locations/[0-9]{1,40}$" });

export const googleProfileLocationSet = defineOperation({
  id: "google_profile.location_set",
  title: {
    en: "Choose the location of the Google profile",
    ja: "Googleプロフィールの店舗を選ぶ",
  },
  description:
    "Choose which location of the connected Google account is this shop, when google_profile_read has the state choose_location. Give location: the name of one of its locations, such as locations/123. " +
    "Pantry then compares the hours, the name and the links of that location with the shop. It changes nothing on Google. Ask the person which location is the shop when the names do not tell you.",
  input: Type.Object(
    { location: locationName },
    { additionalProperties: false },
  ),
  outcome: Type.Object(
    {
      location: locationName,
      /** False: the shop had this location already. */
      changed: Type.Boolean(),
    },
    { additionalProperties: false },
  ),
  refusals: {
    google_profile_location_unknown: {
      status: 422,
      words: {
        en: "That is not a location that the shop can choose now. Nothing changed.",
        ja: "その店舗は現在選べません。変更していません。",
      },
      agent:
        "Call google_profile_read: a location can be chosen only in the state choose_location, from its locations.",
    },
  },
  ...PROFILE_STEP,
  // The location of before is not a choice again without a new sign-in.
  level: 2,
  repeat: "value",
  undo: { kind: "final" },
  card: async (
    context: StepContext,
    { location },
  ): Promise<OperationCard<LocationRefusal>> => {
    const link = await readLink(context);
    const choice =
      link?.answer.state === "choose_location"
        ? link.answer.locations.find((entry) => entry.location === location)
        : undefined;
    if (choice === undefined) return refused("google_profile_location_unknown");
    return {
      kind: "card",
      facts: [
        // The title of a location is text from Google, so it is a value.
        {
          label: LABELS.location,
          before: null,
          after: choice.title,
          written: true,
        },
      ],
    };
  },
  say: {
    en: ({ changed }) =>
      changed
        ? "The location is chosen. Pantry reads its profile at the next look."
        : "The shop had this location already.",
    ja: ({ changed }) =>
      changed
        ? "店舗を選びました。次回の確認でプロフィールを読み込みます。"
        : "この店舗はすでに選ばれています。",
  },
  run: async (
    context: OperationContext<Env>,
    { location },
  ): Promise<OperationRun<LocationSet, LocationRefusal>> => {
    // The shop has this location already: a second run writes nothing.
    const link = await readLink(context);
    if (link?.answer.locationName === location)
      return { kind: "done", outcome: { location, changed: false } };
    const chosen = await chooseGoogleProfileLocation({
      db: context.scope.database,
      organisationId: context.scope.organisationId,
      location,
      now: context.now,
    });
    return chosen.ok
      ? { kind: "done", outcome: { location, changed: true } }
      : refused(chosen.error.code);
  },
});

export const googleProfileDisconnect = defineOperation({
  id: "google_profile.disconnect",
  title: {
    en: "Disconnect the Google profile",
    ja: "Googleプロフィールの接続を解除",
  },
  description:
    "End the connection of the shop to its Google Business Profile, as Disconnect does in the Google Maps section of the Menu Designer page. It takes no input. " +
    "Pantry then gives its access back to Google and forgets the profile. Nothing changes on Google. To connect again, an admin signs in with Google on the page: no tool does that. An owner or admin decides it. Only when the person asks to disconnect.",
  input: Type.Object({}, { additionalProperties: false }),
  outcome: Type.Object(
    {
      /** False: the shop had no connection. */
      disconnected: Type.Boolean(),
    },
    { additionalProperties: false },
  ),
  refusals: {},
  ...PROFILE_STEP,
  // The access of the shop is gone for good: only a new sign-in of a person
  // at Google gives one again.
  level: 3,
  repeat: "value",
  undo: { kind: "final" },
  card: async (context: StepContext): Promise<OperationCard<never>> => {
    const link = await readLink(context);
    const facts: OperationFact[] = [
      {
        label: LABELS.connection,
        before: link === null ? NOT_CONNECTED : CONNECTED,
        after: NOT_CONNECTED,
      },
    ];
    // The name of an account is text from Google, so it is a value.
    if (link !== null && link.answer.accountName !== null)
      facts.push({
        label: LABELS.account,
        before: link.answer.accountName,
        after: null,
        written: true,
      });
    return { kind: "card", facts };
  },
  say: {
    en: ({ disconnected }) =>
      disconnected
        ? "The Google profile is disconnected."
        : "The shop had no Google profile connection.",
    ja: ({ disconnected }) =>
      disconnected
        ? "Googleプロフィールの接続を解除しました。"
        : "Googleプロフィールは接続されていません。",
  },
  run: async (
    context: OperationContext<Env>,
  ): Promise<OperationRun<Readonly<{ disconnected: boolean }>, never>> => {
    const { env, scope, now } = context;
    const link = await readLink(context);
    await disconnectGoogleProfile({
      env,
      db: scope.database,
      organisationId: scope.organisationId,
      fetcher: context.guard(runtimeFetch),
      now,
    });
    return { kind: "done", outcome: { disconnected: link !== null } };
  },
});
