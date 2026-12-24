/** Questions of a baker for each read of Devices, not the words of the read. */
export const DEVICES_QUESTIONS = {
  "device_alarms.read": {
    en: [
      "Did the walk-in alarm go off while we were closed, and is it fixed now?",
      "How long was the cake display too warm yesterday before it was normal again?",
      "Were there any warnings from the sensors this weekend?",
    ],
    ja: [
      "閉店中にウォークインの警報は出ましたか。もう直っていますか？",
      "昨日、ケーキのショーケースは何時から何時まで異常でしたか？",
      "週末にセンサーから警告はありましたか？",
    ],
  },
  "device_activity.read": {
    en: [
      "What was the coldest and the warmest the milk fridge got since yesterday evening?",
      "Show me everything that happened to the mixer sensor this week.",
      "Did the proofing cabinet stay at the right humidity overnight?",
    ],
    ja: [
      "昨日の夕方から、牛乳の冷蔵庫はいちばん高くて何度になりましたか？",
      "今週、ミキサーのセンサーに何が起きましたか？",
      "発酵器の湿度は夜の間ずっと保たれていましたか？",
    ],
  },
  "device_alert_settings.read": {
    en: [
      "How long must the kitchen box be offline before we get a message?",
      "Will I get a device warning on Slack when the shop is closed?",
      "Are the kitchen cameras allowed to take photos?",
    ],
    ja: [
      "厨房の機器が切れてから何分で知らせが来ますか？",
      "閉店後でも機器の警告はSlackに届きますか？",
      "厨房のカメラは写真を撮る設定になっていますか？",
    ],
  },
} as const;
