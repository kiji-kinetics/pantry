import {
  SHOP_ADDRESS_MAX_CHARACTERS as MAX_CHARACTERS,
  SHOP_ADDRESS_MAX_LINES as MAX_LINES,
} from "@kiji-kinetics/commerce-contracts/records/api-shop-location";
import { defineMessages } from "@kiji-kinetics/std/language";

/** The text of the shop location, in English and Japanese. */
export const LOCATION_MESSAGES = defineMessages({
  en: {
    title: "Shop location",
    none: "The shop has no address yet. Buyers who pick up an order do not see where to go.",
    buyersSee:
      "Buyers see the address and a map on the order page of a pickup order. The browser of the buyer loads the map from Google.",
    adminOnly: "Only an admin or the owner can change the location.",
    readFailed: "The shop location could not be read.",
    add: "Add the address",
    change: "Change the location",
    checkMap: "Check on Google Maps",
    pinAt: (position: string) => `The pin is at ${position}.`,
    address: "Address",
    addressNote: "Write it as buyers read it, with the building and the floor.",
    count: (characters: number) =>
      `${characters} of ${MAX_CHARACTERS} characters`,
    wrongPin: "The pin is in the wrong place?",
    positionNote:
      "In Google Maps, right-click the shop and select the two numbers to copy them. Paste them into Latitude. Leave both fields empty to use the address.",
    latitude: "Latitude",
    longitude: "Longitude",
    save: "Save",
    saving: "Saving…",
    saved: "Buyers see the new location now.",
    remove: "Remove the location…",
    removeQuestion: "Remove the location?",
    removeConsequence: "Buyers then see no address and no map.",
    removeConfirm: "Remove",
    removed: "The location is removed.",
    changed: "Another person changed the location. It is now:",
    changedToNone: "Another person removed the location.",
    keepMine: "Save my version",
    takeTheirs: "Use the new one",
    problem: {
      noAddress: "Write the address.",
      tooLong: `The address can have ${MAX_CHARACTERS} characters at most.`,
      tooManyLines: `The address can have ${MAX_LINES} lines at most.`,
      address:
        "The address has a character that is not possible. Type it again.",
      missing: "A position needs both numbers.",
      latitude: "Write a number from -90 to 90, such as 35.710063.",
      longitude: "Write a number from -180 to 180, such as 139.8107.",
    },
    failure: {
      changed:
        "Another person changed the location. Close this form and open it again.",
      other: "The location was not saved. Try again.",
    },
  },
  ja: {
    title: "店舗の場所",
    none: "店舗の住所がまだありません。店頭で受け取るお客様に場所が表示されません。",
    buyersSee:
      "店頭受け取りの注文ページに、住所と地図が表示されます。地図は、お客様のブラウザが Google から読み込みます。",
    adminOnly: "場所を変更できるのは、管理者とオーナーだけです。",
    readFailed: "店舗の場所を読み込めませんでした。",
    add: "住所を追加",
    change: "場所を変更",
    checkMap: "Google マップで確認",
    pinAt: (position) => `ピンの位置：${position}`,
    address: "住所",
    addressNote: "建物名や階も含めて、お客様に見せるとおりに入力してください。",
    count: (characters) => `${characters} / ${MAX_CHARACTERS}文字`,
    wrongPin: "ピンの位置が違うときは",
    positionNote:
      "Google マップで店舗を右クリックし、2つの数字を選ぶとコピーできます。それを「緯度」に貼り付けてください。両方とも空欄なら、住所から場所を探します。",
    latitude: "緯度",
    longitude: "経度",
    save: "保存",
    saving: "保存中…",
    saved: "お客様に新しい場所が表示されます。",
    remove: "場所を削除…",
    removeQuestion: "場所を削除しますか？",
    removeConsequence: "お客様に住所と地図が表示されなくなります。",
    removeConfirm: "削除",
    removed: "場所を削除しました。",
    changed: "ほかの人が場所を変更しました。現在の内容：",
    changedToNone: "ほかの人が場所を削除しました。",
    keepMine: "自分の内容で保存",
    takeTheirs: "新しい内容を使う",
    problem: {
      noAddress: "住所を入力してください。",
      tooLong: `住所は${MAX_CHARACTERS}文字以内で入力してください。`,
      tooManyLines: `住所は${MAX_LINES}行以内で入力してください。`,
      address: "住所に使えない文字があります。もう一度入力してください。",
      missing: "緯度と経度の両方を入力してください。",
      latitude: "-90から90までの数字を入力してください（例：35.710063）。",
      longitude: "-180から180までの数字を入力してください（例：139.8107）。",
    },
    failure: {
      changed:
        "ほかの人が場所を変更しました。一度閉じてから開き直してください。",
      other: "場所を保存できませんでした。もう一度お試しください。",
    },
  },
});

export type LocationText = (typeof LOCATION_MESSAGES)["en"];
