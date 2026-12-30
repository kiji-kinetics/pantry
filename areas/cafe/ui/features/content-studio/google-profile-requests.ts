import {
  parseGoogleProfilePage,
  type GoogleProfilePage,
} from "@kiji-kinetics/control-api";
import {
  controlMutation,
  controlRead,
} from "@kiji-kinetics/control/portal/control-client";
import { controlPath } from "@kiji-kinetics/control/portal/control-paths";
import { isRecord } from "@kiji-kinetics/std";

export async function readGoogleProfile(
  organisationId: string,
  signal: AbortSignal,
): Promise<GoogleProfilePage> {
  return parseGoogleProfilePage(
    await controlRead(controlPath(organisationId, "google-profile"), signal),
  );
}

export type GoogleProfileChange =
  | Readonly<{ kind: "sign_in"; returnPath: string }>
  | Readonly<{ kind: "location"; location: string }>
  | Readonly<{ kind: "disconnect" }>;

export async function changeGoogleProfile(
  organisationId: string,
  change: GoogleProfileChange,
  idempotencyKey: string,
): Promise<string | null> {
  const path = controlPath(organisationId, "google-profile");
  const intent = { kind: "prepared", idempotencyKey } as const;
  switch (change.kind) {
    case "sign_in": {
      const answer = await controlMutation(
        `${path}/start`,
        "POST",
        { returnPath: change.returnPath },
        undefined,
        intent,
      );
      if (isRecord(answer) && typeof answer.authorizationUrl === "string")
        return answer.authorizationUrl;
      throw new Error("The Google sign-in answer is not valid.");
    }
    case "location":
      await controlMutation(
        `${path}/location`,
        "POST",
        { location: change.location },
        undefined,
        intent,
      );
      return null;
    case "disconnect":
      await controlMutation(path, "DELETE", {}, undefined, intent);
      return null;
  }
}
