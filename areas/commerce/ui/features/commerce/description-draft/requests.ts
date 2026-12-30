import {
  controlRead,
  controlWrite,
} from "@kiji-kinetics/control/portal/control-client";
import { parseSharedThreadResponse } from "@kiji-kinetics/control-api/portal/slack-thread";

export async function readDraftSharedThread(
  path: string,
): Promise<string | null> {
  return parseSharedThreadResponse(await controlRead(path));
}

export async function changeDraftSharedThread(
  path: string,
  threadUrl: string | null,
): Promise<string | null> {
  return parseSharedThreadResponse(
    await controlWrite(
      path,
      threadUrl === null ? "DELETE" : "PUT",
      threadUrl === null ? undefined : { threadUrl },
    ),
  );
}
