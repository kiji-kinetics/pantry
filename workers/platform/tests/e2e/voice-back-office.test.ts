import { expect, it } from "vitest";
import { ON_YOUR_SCREEN } from "@kiji-kinetics/control-api/speech/read-back";
import { isRecord } from "@kiji-kinetics/std";
import type { Language } from "@kiji-kinetics/std/language";

import { writeArtifact } from "./bake-support";
import { month, monthState } from "./books-support";
import { draftBody, header } from "./gmail-mailbox-support";
import { replyShop } from "./mail-reply-shop-support";
import { installMemoryFixture, postJson } from "./memory-support";
import { activityCounts, waitingOperations } from "./operation-support";
import { allowWithPasskey } from "./passkey-support";
import { openReadShop, rowsOf } from "./read-journey-support";
import { booksMonths, MILL, openBooks } from "./read-shops/books";
import { SpokenDay } from "./spoken-day-support";

const TOOLS = ["books_bill_post", "books_month_close", "member_invite"];
const BILL = 5_400;
const CUSTOMER = "emi@example.test";
const OPERATOR = "hana@example.test";

type Sentences = Readonly<{
  owe: string;
  oweAnswer: string;
  bill: string;
  cardWaits: string;
  posted: string;
  yen: string;
  wedding: string;
  reply: string;
  spokenCustomer: string;
  sent: string;
  close: string;
  closed: string;
  invite: string;
  whichAccount: string;
  account: string;
  spokenAccount: string;
  invited: string;
}>;

const SENTENCES: Readonly<Record<Language, Sentences>> = {
  en: {
    owe: "How much do we owe the miller?",
    oweAnswer: "You owe Takanashi Mill 43,200 yen.",
    bill: "Post the bill of the miller, 5,400 yen of flour.",
    cardWaits: "A card waits for you.",
    posted: "The bill is in the books.",
    yen: "5,400 yen",
    wedding: "Answer the wedding customer: yes, Friday works.",
    reply: "Yes, Friday works.",
    spokenCustomer: "emi at example dot test",
    sent: "The reply is sent.",
    close: "Close the month. The safe is empty.",
    closed: "The month is closed.",
    invite: "Invite a new operator.",
    whichAccount: "Which Google account?",
    account: "Hana, hana@example.test.",
    spokenAccount: "hana at example dot test",
    invited: "The invitation is ready.",
  },
  ja: {
    owe: "製粉所への未払いはいくらですか？",
    oweAnswer: "Takanashi Millへの未払いは43,200円です。",
    bill: "製粉所の請求書、小麦粉5,400円を記帳してください。",
    cardWaits: "承認待ちのカードがあります。",
    posted: "請求書を記帳しました。",
    yen: "5,400円",
    wedding: "結婚式のお客様に、はい、金曜日で大丈夫ですと返信してください。",
    reply: "はい、金曜日で大丈夫です。",
    spokenCustomer: "emiアットマークexampleドットtest",
    sent: "返信を送りました。",
    close: "月を締めてください。金庫は空です。",
    closed: "月を締めました。",
    invite: "新しいオペレーターを招待してください。",
    whichAccount: "どのGoogleアカウントですか？",
    account: "Hanaさん、hana@example.testです。",
    spokenAccount: "hanaアットマークexampleドットtest",
    invited: "招待を作りました。",
  },
};

it.each(["en", "ja"] as const)(
  "the owner does the back office in %s by voice: the books are heard only on the headset, a bill and a reply wait for their phrase, the close of a month waits for a press, and an invitation waits for the passkey",
  { timeout: 300_000 },
  async (language) => {
    const say = SENTENCES[language];
    const onScreen = ON_YOUR_SCREEN[language];
    const fixture = await installMemoryFixture();
    const { author: owner, organisationId } = fixture;
    await openReadShop(owner);
    await openBooks(fixture);
    const { ended, year: firstMonth } = booksMonths();
    const { gmail, input } = await replyShop(fixture, `voicemail${language}`, {
      from: `Emi <${CUSTOMER}>`,
      subject: "Our wedding cake",
      text: "Can you deliver the cake on Friday?",
    });
    const day = await SpokenDay.open(fixture, owner, language, TOOLS);
    const { model, speaker, headset, words } = day;

    const owed = () =>
      day.uses("bill_suppliers_read", {}, "43200", say.oweAnswer);
    expect(await day.ask(speaker, say.owe, owed())).toBe(onScreen);
    expect(await day.ask(headset, say.owe, owed())).toBe(say.oweAnswer);

    const bills = async () =>
      (await month(fixture, owner, ended)).entries.filter(
        ({ source }) => source.kind === "bill",
      ).length;
    const billsBefore = await bills();
    await day.ask(
      headset,
      say.bill,
      day.uses(
        "books_bill_post",
        {
          bookDate: `${ended}-20`,
          supplierId: MILL,
          memo: "Flour",
          lines: [
            {
              accountCode: "purchases",
              taxCategory: "purchase_8_reduced",
              amount: BILL,
            },
          ],
          lots: null,
        },
        "operation_staged",
        say.cardWaits,
      ),
    );
    const onSpeaker = await day.hearCard(speaker, "books_bill.post");
    expect(onSpeaker).toContain(onScreen);
    expect(onSpeaker).not.toContain(say.yen);
    expect(speaker.waits).toBeNull();
    expect(await day.hearCard(headset, "books_bill.post")).toContain(say.yen);
    expect(await bills()).toBe(billsBefore);
    await day.allow(headset, [model.tell(say.posted)]);
    expect(await bills()).toBe(billsBefore + 1);

    await day.ask(
      headset,
      say.wedding,
      day.uses(
        "mail_reply_send",
        { ...input, body: say.reply },
        "operation_staged",
        say.cardWaits,
      ),
    );
    const reply = await day.hearCard(headset, "mail_reply.send");
    expect(reply).toContain(say.reply);
    expect(reply).toContain(say.spokenCustomer);
    expect(gmail.sends).toHaveLength(0);
    await day.allow(headset, [model.tell(say.sent)]);
    expect(
      gmail.sends.map(({ raw }) => [header(raw, "To"), draftBody(raw)]),
    ).toEqual([[CUSTOMER, say.reply]]);

    const stateOf = () => monthState(fixture, owner, firstMonth);
    expect(await stateOf()).toBe("open");
    await day.ask(
      headset,
      say.close,
      day.uses(
        "books_month_close",
        { month: firstMonth, safeCount: 0, postSafeDifference: false },
        "operation_staged",
        say.cardWaits,
      ),
    );
    const close = await day.hearCard(headset, "books_month.close");
    expect(close).toContain(words.onToday);
    expect(close).not.toContain(firstMonth);
    expect(headset.waits).toBeNull();
    expect(await stateOf()).toBe("open");
    await day.press(headset, await day.onlyCard(), [model.tell(say.closed)]);
    expect(await stateOf()).toBe("closed");

    expect(
      await day.ask(headset, say.invite, [model.tell(say.whichAccount)]),
    ).toBe(say.whichAccount);
    await day.ask(
      headset,
      say.account,
      day.uses(
        "member_invite",
        { email: OPERATOR, role: "operator" },
        "operation_staged",
        say.cardWaits,
      ),
    );
    const invited = await day.hearCard(headset, "member.invite");
    expect(invited).toContain(say.spokenAccount);
    expect(headset.waits).toBeNull();
    const invitations = async () =>
      rowsOf(
        (
          await postJson(
            owner,
            `/v1/control/organisations/${organisationId}/invitations`,
            null,
          )
        ).body,
        "invitations",
      ).filter(isRecord);
    expect(await invitations()).toEqual([]);
    const invitation = await day.onlyCard();
    await day.press(headset, invitation, [model.tell(say.invited)], () =>
      allowWithPasskey(organisationId, owner, invitation),
    );
    expect(await invitations()).toHaveLength(1);
    expect(await waitingOperations(fixture, owner)).toEqual([]);

    await writeArtifact(`operations/voice-back-office-${language}.json`, {
      journey: "voice back office",
      transcript: day.transcript,
      byVoice: await activityCounts(fixture, "voice"),
      byTheAgent: await activityCounts(fixture, "agent"),
    });
  },
);
