import { env } from "cloudflare:workers";
import { expect } from "vitest";
import type { MenuBoardSummary } from "@kiji-kinetics/cafe-control-api";
import type { newConversationId } from "@kiji-kinetics/control-api";
import type { MenuBoardLayout } from "@kiji-kinetics/menu-board-crdt/board";
import { decodeBase64, isRecord } from "@kiji-kinetics/std";

import type { ChatSteps } from "./chat-steps-support";
import { send } from "./device-fleet-support";
import { boardIdOf, createBoard } from "./menu-board-journey-support";
import type { installMemoryFixture } from "./memory-support";
import { decideOperation, waitingOperations } from "./operation-support";

type Fixture = Awaited<ReturnType<typeof installMemoryFixture>>;
type Owner = Fixture["author"];

export async function makeBoard(
  base: string,
  owner: Owner,
  title: string,
  layout: MenuBoardLayout,
  start?: string,
): Promise<string> {
  const created = await createBoard(base, owner.session, {
    title,
    layout,
    ...(start === undefined ? {} : { start }),
  });
  expect(created.status, JSON.stringify(created.body)).toBe(200);
  return boardIdOf(created.body);
}

export async function boardOf(
  base: string,
  owner: Owner,
  boardId: string,
): Promise<MenuBoardSummary> {
  const read = await send(`${base}/menu-boards`, owner.session, "GET");
  const { boards } = read.body as { boards: readonly MenuBoardSummary[] };
  const board = boards.find((candidate) => candidate.boardId === boardId);
  if (board === undefined) throw new Error(`No board ${boardId}`);
  return board;
}

export async function allow(
  fixture: Fixture,
  owner: Owner,
  model: ChatSteps,
  chat: ReturnType<typeof newConversationId>,
  words: string,
): Promise<void> {
  const [card] = await waitingOperations(fixture, owner);
  if (card === undefined) throw new Error("No card waits");
  model.add(model.tell(words));
  const allowed = await decideOperation(fixture, owner, card, "allow");
  expect(allowed.status, JSON.stringify(allowed.body)).toBe(200);
  await model.settled(owner, chat);
}

export async function keep(
  folder: string,
  name: string,
  body: Uint8Array | string,
): Promise<void> {
  const written = await env.JOURNEY_ARTIFACTS.fetch(
    `https://artifacts.test/${folder}/${name}`,
    {
      method: "PUT",
      body: typeof body === "string" ? body : new Uint8Array(body),
    },
  );
  expect(written.status, await written.text()).toBe(200);
}

export function lastPicture(model: ChatSteps): Uint8Array {
  const request: unknown = JSON.parse(model.requests.at(-1) ?? "{}");
  const pictures = recordsOf(request, "messages").flatMap((message) =>
    recordsOf(message, "content").flatMap((part) => {
      const url = isRecord(part.image_url) ? String(part.image_url.url) : "";
      const bytes = decodeBase64(url.replace("data:image/jpeg;base64,", ""));
      return url === "" || bytes === null ? [] : [bytes];
    }),
  );
  const picture = pictures.at(-1);
  if (picture === undefined) throw new Error("The model got no picture");
  return picture;
}

function recordsOf(value: unknown, key: string): Record<string, unknown>[] {
  const list = isRecord(value) ? value[key] : null;
  return Array.isArray(list) ? list.filter(isRecord) : [];
}

export function jpegSize(bytes: Uint8Array): { width: number; height: number } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = 2;
  while (at + 9 < bytes.length) {
    const marker = view.getUint8(at + 1);
    if (marker === 0xc0 || marker === 0xc2)
      return { width: view.getUint16(at + 7), height: view.getUint16(at + 5) };
    at += 2 + view.getUint16(at + 2);
  }
  throw new Error("The picture is not a JPEG file");
}
