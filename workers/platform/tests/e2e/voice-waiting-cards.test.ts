import { env } from "cloudflare:workers";
import { http, HttpResponse } from "msw";
import { expect, it } from "vitest";
import { boundLedger } from "@kiji-kinetics/area-books/server/ledger-scope";
import { insertBakeProposal } from "@kiji-kinetics/area-kitchen/server/bakes/records";
import { parseBakeBoard } from "@kiji-kinetics/kitchen-control-api";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";

import { enableCapability } from "./access-route-support";
import { writeArtifact } from "./bake-support";
import { books, booksDate, setUpBooks } from "./books-support";
import { controlBase, send } from "./device-fleet-support";
import { network } from "./network";
import { organisationDatabase } from "./organisation-database";
import { ORGANISATION_ID } from "./slack-journey-support";
import { microphoneOf, type Transcript } from "./voice-support";
import {
  allowWhatsAppRead,
  installFixture,
  PHONE_NUMBER_ID,
  PROPOSAL_ID,
  readInboxList,
} from "./whatsapp-connector-support";

const REPLY = "Your cake is ready at 4 pm.";
const EDITED = "Your cake is ready at 5 pm.";
const PRODUCT = "Financier";
const SUPPLIER = "Morning Mill";
const BILL = 5_400;
const BAKE_ID = `bake_${"7".repeat(24)}`;
const REFUSED_PRODUCT = "Madeleine";
const REFUSED_BAKE_ID = `bake_${"8".repeat(24)}`;

function placeOf(list: string | null, name: string): number {
  const place = new RegExp(`(\\d): [^:]*${name}`, "u").exec(list ?? "")?.[1];
  if (place === undefined) throw new Error(`${name} is not in ${list ?? "-"}`);
  return Number(place) - 1;
}

const SENTENCES = {
  en: {
    cards: "Read my cards.",
    number: (place: number) =>
      `Number ${["one", "two", "three", "four"][place] ?? ""}.`,
    changed: "The values changed after",
    onScreen: "on your screen",
    sent: "The message is sent.",
    approved: "The bake is approved.",
    posted: "The entry is posted.",
    no: "No.",
    left: "Nothing changed.",
    none: "No card waits for you.",
    amount: "5,400 yen",
  },
  ja: {
    cards: "承認待ちを読んで。",
    number: (place: number) => `${String(place + 1)}番。`,
    changed: "値が変わった",
    onScreen: "画面に表示",
    sent: "メッセージを送信しました。",
    approved: "焼成を承認しました。",
    posted: "仕訳を記帳しました。",
    no: "いいえ。",
    left: "何も変更していません。",
    none: "承認待ちのカードはありません。",
    amount: "5,400円",
  },
} as const;

it.each(["en", "ja"] as const)(
  "a person answers the waiting cards of each page by voice in %s: the values are read back, a changed message asks again, and the shop speaker hears no customer and posts no bill",
  { timeout: 240_000 },
  async (language) => {
    const words = SENTENCES[language];
    const fixture = await installFixture({ reply: REPLY, inbox: true });
    const { owner } = fixture;
    const organisationId = ORGANISATION_ID;
    const page = (method: "GET" | "POST", path: string, body?: unknown) =>
      send(`${controlBase(organisationId)}/${path}`, owner, method, body);
    const sends: string[] = [];
    network.use(
      http.post(
        `https://graph.facebook.com/v23.0/${PHONE_NUMBER_ID}/messages`,
        async ({ request }) => {
          sends.push(JSON.stringify(await request.json()));
          return HttpResponse.json({ messages: [{ id: "wamid.VOICE_SENT" }] });
        },
      ),
    );
    await enableCapability(
      organisationId,
      owner,
      CAPABILITY_KEYS.voiceTranscription,
    );
    await allowWhatsAppRead(owner, await readInboxList(owner));
    const shop = { organisationId, owner: { session: owner } };
    await setUpBooks(shop);
    const db = await organisationDatabase(organisationId);
    const ledger = await boundLedger({ env, db, organisationId });
    if (!ledger.ok) throw new Error(ledger.error.code);
    const { booksId } = ledger.value;
    const draft = await ledger.value.ledger.createDraft(booksId, {
      bookDate: booksDate(),
      source: { kind: "inbox", id: "bill-mill" },
      memo: "",
      counterparty: SUPPLIER,
      lines: [
        { accountCode: "purchases", side: "debit", amount: BILL },
        { accountCode: "cash", side: "credit", amount: BILL },
      ],
      documentIds: [],
      actor: { kind: "agent", id: "inbox" },
    });
    if (!draft.ok) throw new Error(JSON.stringify(draft));
    const now = Date.now();
    for (const [proposalId, productName] of [
      [BAKE_ID, PRODUCT],
      [REFUSED_BAKE_ID, REFUSED_PRODUCT],
    ] as const)
      await insertBakeProposal(db, organisationId, {
        proposalId,
        inventoryItemId: `inventory_${productName.toLowerCase()}`,
        productName,
        origin: "stock",
        caseId: "case_voice_bake",
        workflowId: "financier",
        workflowRevision: 1,
        workflowDigest: "7".repeat(64),
        quantityPieces: 24,
        mouldGroups: 1,
        piecesPerGroup: 24,
        kitchenLocation: "Kitchen",
        oven: { deviceId: "device_oven", name: "Deck oven" },
        stockLocationId: null,
        stockAvailable: 2,
        stockLevel: 12,
        proposedBy: "stock",
        proposedAt: now,
      });

    const transcript: Transcript = [];
    const talk = { organisationId, language, transcript };
    const headset = microphoneOf(talk, { session: owner, hearers: "person" });
    const speaker = microphoneOf(talk, { session: owner, hearers: "shop" });

    const all = await headset.say(words.cards);
    expect(headset.choices).toBe(4);
    await headset.say(words.number(placeOf(all, REFUSED_PRODUCT)));
    expect(await headset.say(words.no)).toContain(words.left);
    await headset.say(words.cards);
    expect(headset.choices).toBe(3);
    expect(await headset.say(words.number(0))).toContain(REPLY);
    const edited = await page("POST", `whatsapp-replies/${PROPOSAL_ID}/edit`, {
      body: EDITED,
    });
    expect(edited.status, JSON.stringify(edited.body)).toBe(200);
    const again = await headset.say(headset.phrase);
    expect(again).toContain(words.changed);
    expect(again).toContain(EDITED);
    expect(sends).toEqual([]);

    const shopList = await speaker.say(words.cards);
    for (const secret of [EDITED, SUPPLIER, words.amount])
      expect(shopList).not.toContain(secret);
    const overheard = await speaker.say(words.number(2));
    expect(overheard).toContain(words.onScreen);
    expect(overheard).not.toContain(words.amount);
    expect(speaker.waits).toBeNull();

    expect(await headset.say(headset.phrase)).toContain(words.sent);
    expect(sends).toHaveLength(1);
    expect(sends[0]).toContain(EDITED);

    await speaker.say(words.cards);
    expect(speaker.choices).toBe(2);
    expect(await speaker.say(words.number(0))).toContain(PRODUCT);
    expect(await speaker.say(speaker.phrase)).toContain(words.approved);
    const bakes = await page("GET", "bakes");
    expect(parseBakeBoard(bakes.body).proposals).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ proposalId: BAKE_ID, state: "approved" }),
        expect.objectContaining({
          proposalId: REFUSED_BAKE_ID,
          state: "rejected",
        }),
      ]),
    );

    const bill = await headset.say(words.cards);
    expect(bill).toContain(words.amount);
    expect(await headset.say(headset.phrase)).toContain(words.posted);
    const month = await books(
      shop,
      shop.owner,
      "GET",
      `/months/${booksDate().slice(0, 7)}`,
    );
    expect(JSON.stringify(month.body)).toContain(SUPPLIER);
    expect(month.body).toMatchObject({ drafts: [] });
    expect(await headset.say(words.cards)).toContain(words.none);

    await writeArtifact(`operations/voice-waiting-cards-${language}.json`, {
      journey: "voice waiting cards",
      transcript,
      sends,
    });
  },
);
