import { parseUserId, type UserId } from "@kiji-kinetics/control-api/ids";
import { parseOrganisationId } from "@kiji-kinetics/kernel/ids";
import { isRecord } from "@kiji-kinetics/std";
import type { SharedScreen } from "@kiji-kinetics/tenancy/data/control-plane";

const ORGANISATION_PATH = /^\/v1\/control\/organisations\/([^/]+)\/(.+)$/u;

const SESSION_PATH = "/v1/control/session";

const ORGANISATION_READS: readonly RegExp[] = [
  /^decisions(?:\/socket)?$/u,
  /^bakes(?:\/sell-outs)?$/u,
  /^commerce\/inventory$/u,
  /^commerce\/order-queue(?:\/socket)?$/u,
  /^commerce\/sold-out$/u,
  /^voice\/vocabulary$/u,
];

const ORGANISATION_CHANGES: readonly RegExp[] = [
  /^operation-decisions\/dec_[0-9a-f]{32}\/(?:allow|refuse|undo)$/u,
  /^operations\/(?:order_queue\.advance|sold_out\.mark)$/u,
  /^spoken-operations$/u,
  /^bakes\/hand-records\/[^/]+$/u,
  /^voice\/(?:grants|transcriptions|turns|confirmations|confirmations\/check)$/u,
];

export function sharedScreenMay(
  request: Pick<Request, "method" | "url">,
  screen: SharedScreen,
): boolean {
  const { pathname } = new URL(request.url);
  if (pathname === SESSION_PATH) return request.method === "GET";
  const match = ORGANISATION_PATH.exec(pathname);
  const path = match?.[2];
  if (path === undefined || match?.[1] !== encodedId(screen)) return false;
  const paths =
    request.method === "GET"
      ? ORGANISATION_READS
      : request.method === "POST"
        ? ORGANISATION_CHANGES
        : [];
  return paths.some((pattern) => pattern.test(path));
}

function encodedId({ organisationId }: SharedScreen): string {
  return encodeURIComponent(organisationId);
}

type PairedScreen = Readonly<{
  screenId: string;
  userId: UserId;
  name: string;
}>;

export function pairedScreenToken(screen: PairedScreen): string {
  return JSON.stringify(screen);
}

export function parsePairedScreen(
  screenToken: string,
  organisationIdRaw: string,
): (SharedScreen & Readonly<{ userId: UserId }>) | null {
  const organisationId = parseOrganisationId(organisationIdRaw);
  const raw: unknown = JSON.parse(screenToken);
  if (
    !organisationId.ok ||
    !isRecord(raw) ||
    typeof raw.screenId !== "string" ||
    typeof raw.userId !== "string" ||
    typeof raw.name !== "string"
  )
    return null;
  const userId = parseUserId(raw.userId);
  return userId.ok
    ? {
        screenId: raw.screenId,
        userId: userId.value,
        name: raw.name,
        organisationId: organisationId.value,
      }
    : null;
}
