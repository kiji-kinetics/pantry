// The office rule of the books (事務処理規程 of the scanner rule, Plan 110):
// the rule that a shop adopts so that a receipt photo has the business cycle
// (at most about 2 months) and then about 7 business days, not 7 business
// days alone (電子帳簿保存法 施行規則 2(6)(i)(ロ)). The rule names the steps
// from the receipt of the paper to its input, and who does each one (NTA
// Q&A, Q53). Its text follows the sample rule of the National Tax Agency,
// cut to the steps of a shop with Pantry. The Portal shows the same text
// that the server keeps as a document of the books.
import { Type, type Static } from "typebox";

import {
  StrictObject,
  recordParser,
  textLimit,
} from "@kiji-kinetics/contract-schema";

/** One line of words with at least one letter: no control character. */
const nameSchema = textLimit(
  Type.String({
    minLength: 1,
    maxLength: 80,
    pattern:
      "^[^\\u0000-\\u001f\\u007f]*[^\\s\\u0000-\\u001f\\u007f][^\\u0000-\\u001f\\u007f]*$",
  }),
);

/**
 * The names in the rule: the business, the person in charge (管理責任者),
 * who checks each photo, and the person who takes the photos (作業担当者).
 * In a shop of one person, both are the owner.
 */
const booksOfficeRuleRequestSchema = StrictObject({
  business: nameSchema,
  manager: nameSchema,
  operator: nameSchema,
});
export type BooksOfficeRuleRequest = Static<
  typeof booksOfficeRuleRequestSchema
>;
export const parseBooksOfficeRuleRequest = recordParser(
  booksOfficeRuleRequestSchema,
  "books.office_rule",
);

/** The office rule of the books, or null; the engine's own record. */
const booksOfficeRuleViewSchema = StrictObject({
  officeRule: Type.Union([
    StrictObject({ fromDate: Type.String(), documentId: Type.String() }),
    Type.Null(),
  ]),
});
export type BooksOfficeRuleView = Static<typeof booksOfficeRuleViewSchema>;
export const parseBooksOfficeRuleView = recordParser(
  booksOfficeRuleViewSchema,
  "books.office_rule_view",
);

/** 2026-12-13 as 2026年12月13日. */
function japaneseDate(date: string): string {
  const [year, month, day] = date.split("-").map(Number) as [
    number,
    number,
    number,
  ];
  return `${year}年${month}月${day}日`;
}

/** The name of the file of a version of the rule. */
export function booksOfficeRuleFileName(date: string): string {
  return `office-rule-${date}.txt`;
}

/**
 * The text of the rule. `fromDate` is the first day of the first version;
 * `revisedOn` is the day of a later version, or null for the first one.
 */
export function booksOfficeRuleText(
  request: BooksOfficeRuleRequest,
  dates: Readonly<{ fromDate: string; revisedOn: string | null }>,
): string {
  const business = request.business.trim();
  const manager = request.manager.trim();
  const operator = request.operator.trim();
  const lines = [
    "スキャナによる電子化保存規程",
    "",
    `事業者名　${business}`,
    "",
    "第1章　総則",
    "",
    "（目的）",
    `第1条　この規程は、${business}（以下「当事業者」という。）が紙で受け取る国税関係書類を、Kiji Pantry（以下「本システム」という。）を使ってスキャナ（スマートフォンのカメラを含む。）で読み取り、電子化して保存するために必要な事項を定める。`,
    "",
    "（運用体制）",
    "第2条　本システムの運用に当たり、次の者を置く。",
    `一　管理責任者　${manager}`,
    `二　作業担当者　${operator}`,
    "2　管理責任者は、作業担当者が法令及びこの規程に従って書類を入力するよう管理し、入力の結果を確認する。",
    "3　管理責任者又は作業担当者が替わったときは、この規程を改定する。",
    "",
    "（利用者の責務）",
    "第3条　本システムの利用者は、自身のアカウントを他人に使わせず、与えられた権限を超えた操作を行わない。",
    "",
    "第2章　対象書類及び入力の時期",
    "",
    "（対象書類）",
    "第4条　この規程の対象は、当事業者が取引先から紙で受け取る領収書、請求書、納品書その他の国税関係書類とする。",
    "",
    "（入力の時期）",
    "第5条　作業担当者は、前条の書類を、受領した日から業務の処理に係る通常の期間（2か月以内）を経過した後、速やか（おおむね7営業日以内）に本システムに入力する。",
    "",
    "第3章　入力の方法",
    "",
    "（読取りの条件）",
    "第6条　書類は、A4の大きさで200dpi相当以上（約387万画素以上）の解像度、赤、緑、青の各色256階調以上のカラーで読み取る。",
    "2　画像の階調を損なう補正は行わない。",
    "3　裏面に記載のある書類は、裏面も読み取る。",
    "",
    "（入力の手順）",
    "第7条　作業担当者は、本システムの「領収書を追加」で書類の画像を入力し、画像が鮮明であることを目視で確認する。",
    "2　管理責任者は、入力された画像と帳簿の記録を速やかに確認する。",
    "",
    "（本システムの記録）",
    "第8条　本システムは、次のとおり書類を記録し、保存する。",
    "一　入力した画像は、訂正又は削除をすることができず、入力の日時とともに保存する。",
    "二　画像と帳簿の記録とを関連付ける。",
    "三　帳簿の記録の訂正は、元の記録を残し、取消しと訂正の記録を加えて行う。",
    "四　取引年月日、取引金額及び取引先で書類を検索でき、日付又は金額は範囲を指定し、二以上の項目を組み合わせて検索できる。",
    "五　画像を画面及び書面に、整然とした形式で速やかに出力できる。",
    "",
    "第4章　原本の取扱い",
    "",
    "（原本の廃棄）",
    "第9条　作業担当者は、入力した書類の紙の原本を、管理責任者の確認が終わるまで保管する。",
    "2　本システムが原本を紙の領収書と表示した書類（解像度が足りないもの又は入力の時期を過ぎたもの）は、紙の原本を保存する。",
    "3　前項以外の書類で、管理責任者の確認が終わったものは、廃棄することができる。",
    "",
    "（保存期間）",
    "第10条　電子化した書類は、国税に関する法律の規定により保存しなければならない期間、本システムに保存する。",
    "",
    "附則",
    `この規程は、${japaneseDate(dates.fromDate)}から施行する。`,
    ...(dates.revisedOn === null
      ? []
      : [`この規程は、${japaneseDate(dates.revisedOn)}に改定した。`]),
  ];
  return `${lines.join("\n")}\n`;
}
