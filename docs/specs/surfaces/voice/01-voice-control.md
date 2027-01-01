# VOX-01 — Voice control

Voice control lets a baker give the Sous Chef agent in the Kiji Pantry Portal a command
with no hands. A person says the wake phrase, or holds a key or a button, and then speaks. A small
model in the browser hears the wake phrase, and no audio leaves the device before it. The
Portal sends the command to a Mac in the shop. If the Mac does not answer, the Portal
sends the audio to the Platform, which uses Workers AI. The transcript enters the chat
through the send path of typed text, so the same policy, approval, receipt and
information-flow rules apply. A short command of the bench ("K-486 ready") does not go
to the agent: the Portal runs it with the request of the page's own button. Pantry keeps
no audio. Voice control takes English and Japanese commands. A shop Mac takes Japanese
commands from service 0.6.0, with Whisper.

## What it does

A **host** runs an engine: `shop_mac` or `workers_ai` (`ChatTranscriptionPath`). An
**engine** is one speech-to-text model with its settings and its noise rule. The
**fallback** is the path through the Platform to Whisper on Workers AI. A **grant** is a
short token that lets one member's device call one Mac.

### Turn voice on

- A member opens **Voice control** in the chat composer or in the account menu. The dialog
  says what happens to the audio, and that fallback audio can be processed outside the
  country. Operators can use the composer on Register, Order queue and Production requests.
- The dialog lists the short commands under **Short commands that Pantry does at once**.
- The setting is for one browser profile and one Organisation
  (`pantry.voice.on.<organisationId>` in `localStorage`). A reload keeps it.
- The Portal loads no voice file before a person turns voice on. It keeps the files in
  Cache Storage (`pantry-voice-v1`), and the dialog gives their size as about 17 MB.
  **Turn off** closes the microphone and deletes them.
- The microphone runs in mono, with echo cancellation and automatic gain on and noise
  suppression off. A member can choose the input device.
- A member chooses the host of the device in the dialog's **Transcription** field:
  **Shop Mac** (the default) or **Cloud**. The note under the field names the engine that
  takes the command. The choice is for one browser profile and one Organisation
  (`pantry.voice.host.<organisationId>`), and a reload keeps it. A change takes effect at
  the next command, with no new microphone start.
- A member chooses the language of the commands in the dialog's **Command language**
  field: **English** or **日本語** (`pantry.voice.language.<organisationId>`, for one
  browser profile and one Organisation). Before a choice, it is the Portal language of the
  member. A change takes effect at the next command. The dialog's lead sentence says what
  the language means. For Japanese it says that the wake phrase stays "Hey Sous Chef",
  and that an approval is a click on the screen. If the shop Mac does not take Japanese
  commands, the **Transcription** field shows **Cloud**, takes no choice, and its note
  says why. "Japanese commands" gives the rules.
- One session for each Organisation works on every Portal page (`features/voice/host.ts`).
  The voice button beside **Ask** in the top row shows that voice listens, needs a tap or
  stopped, and it opens the voice dialog (`features/voice/page-button.tsx`). A quiet beam
  on the bottom edge of the window shows the same states. Leaving the workspace closes
  the microphone, and the setting stays.
- In the chat, the composer sits in a clear frame, and a beam of one colour, the theme
  accent, glows under it while voice is on (`features/chat/composer-glow.tsx`). The
  beam breathes while voice listens for the wake phrase, grows and brightens with the
  voice while a person speaks, and stays lit while the command is transcribed. One light
  in the theme accent crosses the composer's edge while the command is transcribed and
  while the agent works. The mic button shows five bars
  (`features/voice/wave.tsx`). While a person speaks, the bars follow the loudness of the
  microphone stream that is already open. With reduced motion, the states only fade.
- A live state of the composer (starting, listening, transcribing, **Cloud**, the tap to
  start) shows to the left of the mic button, over the composer, so the text and the
  controls never move. A stopped state shows a crossed mic, and the button's label gives
  the reason, for example that voice control is off for the workspace. The dialog gives
  the same reason.
- One device listens in one tab (the Web Lock `pantry-voice-control`). While voice is on,
  the Portal asks the browser to keep the screen awake.
- The Portal counts wakes, near wakes, key holds, wakes with no command, and the texts
  that each host and engine kept or dropped. It keeps numbers only, on the device
  (`pantry.voice.counts`), for the 14 newest days that have counts. It has no age check,
  so a kept day can be older than 14 days. **Turn off** does not clear the counts. The
  dialog shows today and the last 7 days.
- If `voice.transcription` is off, an access prompt opens in place. A person who may
  change the policy can allow it. Another person sees that an owner or admin must allow
  it.

The session status is `off`, `starting`, `listening`, `capturing`, `transcribing`,
`needs_tap` or `blocked`. The reason of `blocked` is `other_tab`, `microphone`,
`microphone_silent`, `voice_disabled` or `failed`. A browser that has the permission can
still give no stream and no error. After 8 seconds the session then stops with
`microphone_silent`, so that a person can try again. While the browser still asks for the
permission, the session waits.

### Start a command

An `AudioWorklet` gives the listening worker 80 ms chunks of 16 kHz mono audio. Silero VAD
reads all audio. The wake model runs only within 2 s of speech. Audio stays in the worker.
The worker holds at most 50 chunks (4 s). If the device cannot keep up, the worker drops
the oldest chunk, so a capture can lose audio with no message to the person.

- **Wake phrase.** The phrase in the code is "Hey Sous Chef" (`WAKE_PHRASE`), with the model
  `hey_sous_chef.onnx` (`WAKE_MODEL`). A score of at least 0.995 wakes the Portal. The worker
  scores only a full window of 16 embeddings. A new phrase is one release of five parts:
  these two constants, the model in `apps/portal/public/voice/`,
  `scripts/shop-voice/wake-phrase.json` and the first name of `ASSISTANT_NAMES`
  (`surfaces/voice/server/vocabulary.ts`). Keep the old model file until one wake on the new
  model works in production.
- **Held key.** While the page has focus, a person holds Right Option (Right Alt on other
  systems), speaks and releases. The code also accepts Fn on a browser that reports it.
  The capture keeps 160 ms from before the press and runs 240 ms after the release.
- **Held button.** Kitchen mode has a microphone button for a screen with no keyboard
  (PRT-01). A press starts the capture of the held key and a release ends it
  (`startTalk`, `endTalk`, `giveUpTalk` of `VoiceSession`). Space and Enter hold it too.
- A press under 180 ms is silent. A press with Control, Command or Shift does not start.
  Another key or a lost focus gives up the command, and no audio leaves the device.
- A high tone (880 Hz) marks the start and a middle tone (660 Hz) the end. Two low tones
  (440 Hz) say that nothing goes.
- After a wake, the capture ends at 0.8 s of silence. If no speech comes in 4 s, it ends
  with the low tones. The longest capture for each start is 14.96 s.

### One command

1. The Portal encodes the capture as a WAV file: 16-bit PCM, 16 kHz, mono.
2. If the device's host is **Cloud**, the Portal posts the file to the Platform, with the
   language in the header `x-pantry-voice-language`. The Portal then makes no Mac check
   and sends no request to the Mac, and the browser reads the answer aloud. Else, if the
   last check says that the Mac answers and lists the command language, the Portal posts
   the file to the Mac with its grant. A Japanese command carries the language header,
   and an English command carries none ("Japanese commands" gives the rule). The Portal
   waits 1 s plus 0.3 s for each second of audio (`voiceMacDeadlineMs`). A Mac that does
   not list the language gets no command, and the Portal posts the file to the Platform.
3. If the Mac fails, is busy, has no loaded model, or refuses the grant or the language,
   the Portal posts the same file to the Platform. A late Mac answer is dropped, so one command gives one
   message. A `rate_limited` or `too_long` answer from the Mac is a refusal, with no
   fallback.
4. The Portal runs the text check. If no text stays, it plays the low tones.
5. The Portal reads the text as one of these commands:

| Command        | When                                                                                    | Effect                                                    |
| -------------- | --------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| `stop`         | The whole text is "stop" or "cancel", or a Japanese stop word (see "Japanese commands") | The chat stops the turn and sends no message              |
| Stop, by sound | A turn runs, and one word is in the engine's `heardAsStop` list                         | The same                                                  |
| Confirm        | An approval card waits, and the text holds the card's noun at the end or before digits  | The Platform checks the phrase. Nothing goes to the agent |
| `steer`        | The text starts with "change" or "instead", or with 変更, 代わりに or かわりに          | A `steer` command while a turn runs, else a message       |
| Short command  | The text is a short command of the bench (see below), and no card's phrase matches      | The Portal runs it. Nothing goes to the agent             |
| `send`         | Any other text                                                                          | A message when the agent is idle, else `next`             |

The message records `inputMode` with the host and the engine, and the timeline shows a
microphone mark. A spoken command leaves the person's draft and attached files as they
are. If the chat is closed, the command opens it beside the page, in the chat of the last
spoken command. If the chat is not ready in 10 s, the Portal speaks a refusal and sends
nothing.

**The answer in place.** On kitchen mode no chat opens. `SpokenChat`
(`surfaces/portal/ui/features/chat/spoken-chat.ts`) takes the command, sends it to the chat
of the last spoken command and follows the answer. It starts a new chat if that chat is
archived, not readable, or waits for a permission. The session keeps the last command and
what the Portal said to it (`VoiceSession.turn()`), and the screen shows both. While the
turn runs, `SpokenChat` reads the state of the chat every 5 s. When the person leaves
kitchen mode, the turn goes on and its answer is in the chat.

On the shop Mac host, the Portal checks the Mac every 30 s while voice is on, and every
3 s while its model loads, for each command language. The chat composer shows **Cloud**
when the next command will use the fallback, for each host. The mark's tooltip gives the
reason: the person chose the cloud, the Mac takes English commands only, or the Mac does
not answer.

### Short commands

A short command is a fixed form that `readBenchCommand` (`features/voice/bench-command.ts`)
reads from the kept text. The workspace frame runs it (`surfaces/portal/ui/voice-bench.tsx`)
with the request module of the page that has the same button, under the member's own
role. It takes no turn of the agent, enters no chat and leaves no message. The Platform
records the change as it records the press of the button.

| The person says                                          | The Portal sends                                         | The Portal answers                             |
| -------------------------------------------------------- | -------------------------------------------------------- | ---------------------------------------------- |
| "K-486 ready", "order K-486 is ready", "ready K-486"     | `advance` with `ready` for the order with this code      | "K 4 8 6 is ready. 3 to make."                 |
| "Hand over K-486", "K-486 handed over / collected"       | `advance` with `hand_over`, only for an order at `ready` | "K 4 8 6 is handed over."                      |
| "Baked 36 matcha financier", "36 matcha financier baked" | A hand bake record with 36 planned and 36 good pieces    | "36 Matcha financier recorded. Say undo to …"  |
| "Pear pastry sold out", "sold out of pear pastry"        | The sold-out mark of the menu item, until midnight       | "Pear pastry is sold out today. Say undo to …" |
| "Undo", "undo that"                                      | The undo of the last bake, or the mark removed           | "The bake of 36 Matcha financier is undone."   |

**Commands of an operation.** Any other sentence goes to `POST …/spoken-operations` first.
The Platform compares it with the words of the operations (FND-12), in English and
Japanese, with no model request. "Stop the discount WELCOME10" and 「割引WELCOME10を停止」
are the first ones. If no operation has the words, the sentence is a message for the
agent, after this one request. A step above level 1 waits: the Portal says the values and
the phrase of that card, or that the card is on Today.

- A code is an optional letter and two to four digits. Digits alone name the order only
  when one order in the queue has them. A count is digits, or a word from one to twelve.
- A product name matches a record with exactly the spoken words, with a plural "s"
  ignored. Else it matches each record that has every spoken word. For two or more
  records, the Portal asks "Which one: … or …?" and sends nothing. The bake reads the
  counted products of the Bakes page, and the mark reads the items of "Sold out today".
- If no order, product or item matches, the Portal says so and sends nothing. A sentence
  that starts as a question ("is the pear pastry sold out") is no short command.
- "Undo" works for two minutes after the command, on the device that heard it, for the
  last bake or mark. An order has no way back, and "undo" says so.
- A spoken approval comes first: while a card's phrase matches, the text is a
  confirmation attempt.
- On a page without chat access, a member gets the short commands only. For other
  speech the Portal says "Say a short command. For example: K-486 ready."
- If the request fails, the Portal says "That did not work. Look at the screen."

### Japanese commands

A device whose command language is Japanese sends each command with the language, and
Whisper hears it with `language: "ja"`, on the shop Mac or on Workers AI. The wake phrase
stays "Hey Sous Chef".

**The shop Mac and the language.** A Mac takes the language of a command since service
0.6.0, in the request header `x-pantry-voice-language`, and its `GET /health` answer lists
the languages of its engine in the response header `x-pantry-voice-languages` ("en, ja").
Whisper takes English and Japanese. Qwen3-ASR takes English only, because nobody measured
it on Japanese commands. A new Portal works with a service from before 0.6.0, whose CORS
preflight refuses the request header. A Portal tab from before this release works with
service 0.6.0:

- The Portal sends the header to a Mac only for a command that is not English, and only
  when the Mac's last health answer lists that language. An English command sends what it
  sent before the header, so each service takes it.
- A Mac that lists no Japanese gets no Japanese command. The device then uses the
  fallback for each command, and the composer shows **Cloud**. A health answer with no
  list means English only.
- In the dialog, the **Transcription** field is a choice (**Shop Mac** or **Cloud**) for
  a Japanese device when the Mac takes Japanese. Else it shows **Cloud** with no choice,
  and its note says why: the service on the Mac is older than 0.6.0, or the Mac's engine
  takes English only. The Mac's last check on this device decides. With no check (voice
  is off, or the device chose the cloud), the manager's list of Macs decides, from the
  Mac's service version and engine (`voiceMacLanguageLimit`).
- The list is in a response header because a tab from before this release reads the
  body of the health answer with a closed shape. A new field in the body would read as no
  answer, and that tab would send each command to the fallback until a reload. From this
  release, the Portal's health shape takes fields that it does not know, so a later
  service can add one to the body.
- The Mac's spoken answers stay English (Kokoro). A Japanese sentence goes to the
  browser's voice (see "Spoken answers").

The readers take both languages at once: a text with kana or kanji is read with the
Japanese forms, and any other text with the English forms. `features/voice/japanese.ts`
first makes one form of the text: NFKC (one width for letters and digits), lower case, and
one space for each run of punctuation.

| The person says                                                                | The Portal reads                   |
| ------------------------------------------------------------------------------ | ---------------------------------- |
| ストップ, 止めて, とめて, やめて, キャンセル, 中止 (the whole text)            | `stop`                             |
| 変更…, 代わりに…, かわりに… (the start of the text)                            | `steer`                            |
| 「K486 できました」, 「注文K486 準備できました」, 「A523 完成です」            | `advance` with `ready`             |
| 「J449 お渡し」, 「H412にお渡ししました」, 「J449 受け取り済み」               | `advance` with `hand_over`         |
| 「抹茶フィナンシェ 36個 焼けました」, 「36個の抹茶フィナンシェを焼きました」   | A hand bake record with 36 pieces  |
| 「洋梨のデニッシュ 売り切れ」, 「エスプレッソが売り切れました」, 「…完売です」 | The sold-out mark of the menu item |
| 取り消し, 取消し, 取り消して, 元に戻して                                       | The undo of the last bake or mark  |

- A stop word and an undo word can end with ください. A ready form ends with できました,
  出来ました, 準備できました, 完成, 完成です or 完成しました, or with a close form (できた,
  できあがりました, 準備完了). A hand-over form ends with お渡し, お渡ししました, 渡しました,
  お渡し済み or 受け取り済み. A bake form ends with 焼けました, 焼きました, 焼き上がりました,
  焼き上がり, 焼けた or 焼いた. A sold-out form ends with 売り切れ, 品切れ or 完売, with
  です, ました or しました.
- A code is an optional Latin letter and two to four digits, with 注文 before it, 番
  after it and one particle (に, を, は, が) as options. Whisper writes the letter K as 計
  and 番 as 万, so the reader takes both. Digits that the engine wrote apart ("K の 4, 8,
  6") make no code. Digits alone name the order only when one order in the queue has them.
- A count is digits or a kanji number (六, 十二, 四十八, 百二十) with a counter: 個, 枚, 本,
  つ or 台.
- A sentence that ends with か or "?" is a question for the agent, never a short command.
- Japanese has no spaces, so a name is compared as one text: NFKC, katakana as hiragana,
  and no space, punctuation or particle at its end (を, が, は, も). A record with exactly
  the spoken text wins alone. Else each record whose name contains the text matches, and
  for two or more the Portal asks which one. So 黒ゴマ names 黒ごま. A name that the engine
  wrote in another script (マッチャラテ for 抹茶ラテ) matches no record.
- The Portal speaks its own sentences in Japanese (see "Spoken answers"). It says a code
  as the page writes it, with no hyphen: "K486".
- A spoken approval is an English phrase. In Japanese mode a card shows no phrase, the
  Portal asks the Platform for none, and no speech is a confirmation attempt.

**The measure (22 December 2026).** 87 commands: 29 Japanese phrases in three macOS voices,
with clean audio, through Whisper large-v3-turbo with `language="ja"` and a shop
vocabulary. Whisper wrote 68 of the 87 commands correctly (three of them with 計 for K),
and the readers read each of these 68 as its command. No question and no steer text was
read as a short command. The cloud speed in Tokyo is not measured.

**The time on the shop Mac (22 December 2026).** The same 87 clips (0.7 to 4.3 s of
audio) through the Mac service's own engine (`WhisperMlx.hear`, loaded and warm) on an M4
Pro, three times each. In Japanese mode a command took 0.56 s at the median, 0.68 s at
p95 and at most 0.77 s. Each of the 87 met the Mac deadline, and the slowest used 51% of
it. Three of four English clips took 0.40 to 0.56 s in English mode; the fourth gave no
text and took 0.9 to 1.4 s, inside its deadline of 1.66 s. A pause of 15 s before a
command costs no time. Other programs on the same GPU do: with two other MLX programs, a
command took 0.7 to 1.5 s, and 1 of 33 missed its deadline by 5 ms. An earlier measure of
the same day gave 1.4 to 1.95 s for each command. Its cause is not proven; such a load is
the likely one. The deadline stays as it is. A Mac with less memory or an older chip is
not measured.

**Limits.** A code that a person reads digit by digit fails. Whisper can mishear a letter
(H412 as H410 or A1412): such a code names no order, or another order if one has it. A
name in another script fails. On the shop Mac, only Whisper hears Japanese, and the answer
voice is English. A spoken approval has no Japanese phrase. No real voice and no shop
noise is measured.

### The text check

`keptVoiceText` (`packages/control-api/src/voice-text-check.ts`) runs in the Portal on the
text of every host and engine, for both languages at once. A sentence ends at ".", "!"
or "?" with a space after it, or at 。, ！ or ？ with no space. The check drops a sentence
with a subtitle credit, also the Japanese lines ご視聴ありがとうございました, チャンネル登録
and 字幕. It also drops a list with "," or 、 when at least two parts, and at least half
of the parts, are vocabulary names. It drops the whole text if the text is only "Thank
you", ありがとうございました or ありがとうございます, or if it repeats a phrase of up to four
words five times. A Japanese text with no spaces is dropped if it repeats a piece of 2 to
12 characters five times. So a spoken bare list of shop names is lost.

### Spoken answers

The Portal speaks the first two sentences of the answer as they arrive, and "More on
screen." for a longer answer. On kitchen mode it says "The rest is in the chat." The marks
of a list ("-", "1.") and of bold text are not a part of a sentence. A wake phrase or a held key stops the speech. "Stop" or
"cancel" leaves the rest unspoken. If an answer changes after its start, the Portal speaks
the first two sentences of the new text. If the turn waits for a permission, the Portal
says "This needs your approval on the screen." A sentence of the answer ends at ".", "!"
or "?" with a space after it, or at 。, ！ or ？ with no space.

Each sentence that voice control speaks itself (a refusal, "More on screen.", the answer of
a short command) is in one catalogue in English and Japanese
(`features/voice/spoken-sentences.ts`). The command language of the device chooses the
sentence, not the Portal language.

The Mac makes the speech at `POST /speech`, in the Kokoro `af_heart` voice. If it does not
answer in 5 s, or the device has not opened audio, the Portal uses the browser's voice.
The text of each utterance chooses the voice: a text with kana or kanji goes to the
browser's speech synthesis with `lang = "ja-JP"` and never to the Mac, whose voice is
English only.

### Spoken approvals

An approval card that a click can approve also shows a phrase while voice listens for
English commands. A phrase is English only: a device whose command language is Japanese
gets no phrase, and its approval is a click.

| Card (`target.kind`)  | Phrase                            |
| --------------------- | --------------------------------- |
| `configuration_draft` | "confirm change" and three digits |
| `slack_draft`         | "send message" and three digits   |
| `email_draft`         | "send email" and three digits     |
| `operation`           | "confirm change" and three digits |

- The digits are three, five, six, seven and nine. The Portal shows and speaks the phrase,
  and it speaks each phrase one time. When a page shows the card of a short command
  (`showVoiceCards`), that card gives the phrase, and the short command says only the
  values.
- The Platform compares the words after `normalizeVoicePhrase`, which ignores case and
  punctuation and joins digits. Only an exact match passes.
- A match spends the phrase. The Portal then runs the card's own click, so the card's
  route keeps its role check and receipt. If that click fails, the card shows a new
  phrase.
- A phrase works one time, for one member, in one chat, for 30 minutes. Five refused
  checks spend it. A refused check counts on each open phrase of the member in the chat.
  The transcript of a refusal is not stored.
- The phrase of an operation belongs to the digest of its card, so it confirms the values
  that the person heard and no other values. It decides level 2 at most: each voice near a
  device can speak (FND-12). A value that a person wrote stays on the screen.
- A permission prompt stays click only. A commerce approval has no phrase and keeps its
  own step-up.

### The shop Mac

`services/shop-voice` is a Python service (version 0.6.0) for Apple silicon and macOS 14
or later. It runs as the `launchd` job `sh.kiji.pantry.shop-voice` from
`~/.pantry-voice`, in the session of the person who installed it. The install needs no
administrator.

1. An admin selects **Add a shop Mac**. Pantry makes a `vmac_…` id, a random name and a
   one-time code that ends after 15 minutes. It stores only the SHA-256 of the code.
2. The Portal shows one install command for the script at `/shop-voice/install.sh`.
3. The code gives the credential `svm1.<organisationId>.<macId>.<secret>` and the Mac's
   grant key. Pantry stores only the hash of the secret.
4. The Mac downloads the pinned engine and voice files, with resume and a SHA-256 check.
   It gets a Let's Encrypt certificate through a DNS-01 challenge and keeps the private
   key.
5. Every 60 s, the Mac sends its private address, version, model state and engines. The
   Platform never calls the Mac. If the address changes, the Platform updates the DNS
   name. The Platform writes the Mac's row when a reported field changes, else at most
   every 5 minutes. The Mac counts as answering for 8 minutes after the last write, so
   after a Mac stops, the Devices page and a new grant can still name it for up to 8
   minutes. The Portal's own check of the Mac every 30 s finds the stop first and uses
   the fallback.

The Portal reaches the Mac at `https://<nameId>.voice.<zone>`. The DNS record holds the
Mac's private IPv4 address, and the Platform refuses a public address.

- The engine and the answer voice load at a member's `GET /health`, never when the
  service starts. `POST /speech` also starts the load of the answer voice. An engine
  change loads the new engine at once if the old engine was in memory, with no member
  check. Each model unloads 30 minutes after its last check or call.
- If more than one Mac is enrolled, a grant names only the Mac with the latest fresh
  heartbeat. If that Mac fails, the Portal uses the fallback until a new grant names
  another Mac.
- The Mac runs one command and holds two more. After that it answers `busy`.
- No audio goes to disk. No transcript or answer text goes to a log or to the Platform.
- The service keeps the Mac awake. It updates only with `install.sh --update`. Run that
  after the release of the Portal and the Platform, not before.
- At a revoke, the Platform clears the Mac's secrets and removes its DNS names. If DNS
  fails, the revoke answers `dnsRemoved: false`, and the row keeps the private address
  that the name still holds. The 15-minute run tries each such name again
  (`retryRevokedVoiceMacNames`), and clears the address when the name is gone. At the
  first refused heartbeat (a 401 answer), the Mac stops all answers. After five refused
  heartbeats, it deletes its models, certificate and credential and stays stopped. Only
  an accepted heartbeat resets the count. A 503, a lost network or an answer that the
  service cannot read (no JSON object, a cut body, no list of terms) does not reset it,
  and does not stop the service: it asks again at the next heartbeat. The
  revoke dialog says this: the Mac stops within about one minute and deletes its files
  within about five minutes.

### Speech engines

| Engine id                | Hosts                    | Languages on the Mac | Download            | Peak memory | Licence    |
| ------------------------ | ------------------------ | -------------------- | ------------------- | ----------- | ---------- |
| `whisper-large-v3-turbo` | `shop_mac`, `workers_ai` | English, Japanese    | 1,613,977,880 bytes | 2.48 GB     | MIT        |
| `qwen3-asr-1.7b`         | `shop_mac`               | English              | 4,080,707,826 bytes | 4.98 GB     | Apache-2.0 |

- A new Mac runs Whisper (`DEFAULT_MAC_VOICE_ENGINE`). The fallback always runs Whisper
  (`CLOUD_VOICE_ENGINE`), in each command language. Whisper is the choice of the owner: do
  not propose another speech model without a request.
- The languages of each engine on the Mac are in the catalogue (`macLanguages` in
  `voice-engines.ts`) and in the engine's module on the Mac (`languages`). The two lists
  must agree. A manager who chooses Qwen3-ASR for a Mac sends the Japanese commands of the
  shop to the fallback.
- An admin chooses each Mac's engine in the voice dialog, among the engines that its
  service reports. The heartbeat answer carries the choice (`engineChoice`).
- The Mac answers with its old engine until the new files are complete, and then changes.
  Only one engine is in memory. During the load, the Portal uses the fallback.
- The files of an unused engine stay for 14 days, so a change back needs no download.
- **Whisper rule:** a segment with `avg_logprob` under -1.4 or `compression_ratio` over
  2.4 is noise, on the Mac and on Workers AI. Workers AI also runs with `vad_filter`. On
  Workers AI, a segment with no `avg_logprob` is noise, and an answer with no segment
  list keeps its whole text with no noise rule.
- **Qwen3-ASR rule:** a text that compresses more than 2.4, or a decode that reaches 160
  tokens, is noise. The decode stops early when its first three comma parts are the first
  three vocabulary terms. It also stops when 60 or more characters compress more than 2.4.

### The shop vocabulary

`readVoiceVocabulary` builds one list for the Mac, the fallback and the text check. The
agent's names come first: "Sous Chef" and "Pantry". Then each source gives one
name in turn. The sources are published products (the menu first), active recipes, active
stock items, and devices with the enrollment `active` or `restricted`. The list holds at
most 60 terms and 600 characters. Whisper takes it as `initial_prompt`, and Qwen3-ASR as
its system prompt.

If a source fails, the route answers 503, so the Mac keeps its last list in memory. The
fallback waits at most 800 ms for the list, and then runs with no prompt. A shop with no
Commerce merchant has no products, recipes or stock items, and this is not a failure: its
list holds the agent's names and the devices.

### Agents

Sous Chef has no voice tool. A spoken command reaches it as a chat message. A short
command does not reach it; the agent does the same actions in the chat with
`order_queue_advance`, `sold_out_mark` and `hand_bake_record`. The tool
`device_read` (DEV-01) returns each shop Mac that is not revoked: `macId`, name,
enrollment, connection, `modelState`, `engine`, `engineChoice` and `needsAttention`. It
gives no network address. The agent cannot choose an engine, because a change downloads up
to 4.1 GB onto shop hardware and changes the model that hears spoken approvals. The agent
also cannot choose a device's host: it is a setting of the member's browser, as the
microphone is, and the agent has no tool that reaches the browser's storage. The command
language is such a setting too, so the agent gets nothing new for it, also on the shop
Mac.

## Contracts

### Regional D1 tables

| Table                     | Holds                                                                                                                                                                                                                                                      |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `voice_mac`               | One Mac: `state` (`pending`, `enrolled`, `revoked`), `name_id`, code and credential hashes, last heartbeat, private address, service version, `model_state` (`none`, `downloading`, `unloaded`, `loading`, `loaded`), `engine`, `engines`, `engine_choice` |
| `voice_transcription_use` | One fallback call: member, device, start, finish and billed `audio_milliseconds`. It holds no text                                                                                                                                                         |
| `voice_confirmation`      | One phrase: member, chat, `target_kind`, `target_id`, `phrase`, `state` (`open`, `matched`, `spent`), `refused_attempts`, and the host and engine of a match                                                                                               |

The baseline is `workers/platform/migrations-regional/0001_current_schema.sql`. Voice
has no Actor SQLite table and no event kind. Production holds its tables, and its
patch scripts (`voice-*-d1-patch.sql`) are in git history.

### Control routes

The routes (`surfaces/voice/server/routes.ts`) are under
`/v1/control/organisations/:id/voice`. A write needs the control session and the CSRF
header. A grant, a transcription and the vocabulary need the operator role, because a
short command needs only the text, and its own request asks for the operator role too.
The phrase of an operation card (FND-12) needs the operator role too, because its decision
checks the role of the change. The phrase of each other card, and each other route, needs
the admin role, as the chat does. A role refusal is a 404. A shared kitchen screen
(FND-06) has the role of an operator: it takes the short commands and the phrase of a
decision, and it has no chat.

| Route                                | Role     | `voice.transcription` | Purpose                                                                                                                                 |
| ------------------------------------ | -------- | --------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /grants`                       | Operator | Required              | The Mac's origin and a grant, or `mac: null`                                                                                            |
| `POST /transcriptions`               | Operator | Required              | The fallback. `x-pantry-voice-device` names the device, and `x-pantry-voice-language` the language (`en` or `ja`; no header means `en`) |
| `GET /vocabulary`                    | Operator | Required              | The names for the text check                                                                                                            |
| `GET /confirmations?conversationId=` | Operator | Not read              | The member's receipts in one chat                                                                                                       |
| `POST /confirmations`                | Operator | Required              | The phrase of one card                                                                                                                  |
| `POST /confirmations/check`          | Operator | Required              | Check a transcript: `matched` or `refused`                                                                                              |
| `GET /macs`, `POST /macs`            | Admin    | Not read              | List the Macs, or start an enrollment                                                                                                   |
| `POST /macs/:macId/revoke`           | Admin    | Not read              | Revoke a Mac and remove its DNS names                                                                                                   |
| `POST /macs/:macId/engine`           | Admin    | Not read              | Choose the engine of a Mac                                                                                                              |

The refusals are `voice_disabled` (403); `voice_device_invalid`, `voice_language_invalid`,
`voice_audio_invalid`, `voice_confirmation_invalid` and `voice_engine_invalid` (400);
`voice_mac_not_found`
(404); `voice_engine_unsupported` (409); `too_long` (413); `rate_limited` (429); and
`transcription_unavailable`, `voice_vocabulary_unavailable` and `voice_dns_unavailable`
(503).

The chat route (`surfaces/portal/server/control/routes/chat.ts`) answers `voice_disabled`
for a message with `inputMode` while the capability is off. So a valid Mac grant cannot
put a command in the chat.

### Mac routes

| Route                                                | Caller             | Purpose                                                               |
| ---------------------------------------------------- | ------------------ | --------------------------------------------------------------------- |
| `POST /v1/voice-macs/enroll`                         | Mac, with the code | The credential, grant key and name                                    |
| `POST /v1/voice-macs/heartbeat`                      | Mac                | Address, version, model state, engines. The answer has `engineChoice` |
| `GET /v1/voice-macs/vocabulary`                      | Mac                | The shop vocabulary                                                   |
| `PUT`, `DELETE /v1/voice-macs/certificate-challenge` | Mac                | The DNS-01 TXT record                                                 |
| `GET /health` on the Mac                             | Portal             | Model state, `busy`, version, engine. It starts the model load        |
| `POST /transcriptions` on the Mac                    | Portal             | A WAV file, answered with `{ text, audioSeconds, engine }`            |
| `POST /speech` on the Mac                            | Portal             | `{ text }`, answered with a WAV file                                  |

The Platform routes are in `surfaces/voice/server/mac-routes.ts`. The Mac serves
HTTPS on port 443 (`shop_voice/server.py`) and admits only a listed Portal origin and a
valid grant. Its refusal codes are `origin_refused`, `grant_refused`, `rate_limited`,
`too_long`, `audio_invalid`, `speech_invalid`, `language_invalid`, `language_unsupported`,
`busy`, `model_not_ready` and `not_found`.

`POST /transcriptions` on the Mac reads the header `x-pantry-voice-language`: `en` or
`ja`, and no header means `en`. Another value gets `language_invalid` (400). A language
that the engine does not take gets `language_unsupported` (409): the engine that hears the
command decides, because the engine can change while a command waits. The preflight
allows the headers `authorization`, `content-type` and `x-pantry-voice-language`. `GET
/health` lists the engine's languages in the response header `x-pantry-voice-languages`,
which `Access-Control-Expose-Headers` names. `POST /speech` reads no language.

A grant is `vg1.<payload>.<signature>`, signed with HMAC-SHA-256. Each Mac has its own
key, which HKDF derives from `DATA_ENCRYPTION_ROOT`. The Mac checks the grant with no call
to the Platform. A grant has no authority at the Platform.

### Capability and configuration

- The capability `voice.transcription` is in
  `foundation/authority/authorization/capability-catalogue.ts`, with the modes `enabled`
  and `disabled`. A new Organisation has it enabled. An Organisation with no policy row
  gets a disabled row from `scripts/capability-policy-backfill-sql.mjs`.
- The Worker binds Workers AI as `AI` and calls `@cf/openai/whisper-large-v3-turbo`, with
  no AI Gateway. It passes the language of the request: `en` or `ja`.
- `VOICE_DNS_ZONE_ID`, `VOICE_DNS_ZONE_NAME` and `VOICE_DNS_API_TOKEN` configure the Mac
  names. Without them, no Mac can enroll, and every command uses the fallback.
- A DNS call that the API refuses writes the warning `voice.dns.refused` to Workers Logs,
  with the step, the record type, the HTTP status and the API's error codes. A call that
  fails writes `voice.dns.failed`. Neither holds the token. The Mac gets only
  `voice_dns_unavailable`, so a token for the wrong account or with no DNS edit right shows
  first in the log.

### Code

| Part                                          | Path                                                                                       |
| --------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Shapes, engine catalogue, text check          | `packages/control-api/src/voice.ts`, `voice-engines.ts`, `voice-text-check.ts`             |
| Platform routes, records, engine, Mac rows    | `surfaces/voice/server/`                                                                   |
| Portal session, path choice, commands, dialog | `surfaces/voice/ui/features/voice/session.ts`, `transport.ts`, `command.ts`, `control.tsx` |
| Short commands: the reader and the runner     | `surfaces/voice/ui/features/voice/bench-command.ts`, `surfaces/portal/ui/voice-bench.tsx`  |
| Japanese text forms, spoken sentences         | `surfaces/voice/ui/features/voice/japanese.ts`, `spoken-sentences.ts`                      |
| Device settings: voice on, host, language     | `surfaces/voice/ui/features/voice/setting.ts`                                              |
| Listening worker and its files                | `surfaces/voice/ui/features/voice/wake-worker.ts`, `apps/portal/public/voice/`             |
| Chat send of a spoken command                 | `acceptVoiceCommand` in `surfaces/portal/ui/features/chat/route.tsx`                       |
| The answer with no chat page                  | `surfaces/portal/ui/features/chat/spoken-chat.ts`, `spoken-command.ts`                     |
| The bar and the answer of kitchen mode        | `surfaces/portal/ui/features/kitchen-mode/`                                                |
| Mac service and engines                       | `services/shop-voice/shop_voice/`, `shop_voice/engines/`                                   |
| Journeys, benches, wake model tools           | `scripts/shop-voice/`, `scripts/plan-82-g04/`                                              |

## Rules and limits

### Permissions

| Action                                             | Viewer | Operator                        | Admin and owner                 | Agent                          |
| -------------------------------------------------- | ------ | ------------------------------- | ------------------------------- | ------------------------------ |
| Get a grant, use the fallback, read the vocabulary | No     | Yes                             | Yes                             | No                             |
| Give a short command                               | No     | The request of its page decides | The request of its page decides | No, it has the chat tools      |
| Get or check a phrase                              | No     | For an operation (FND-12)       | Yes                             | No                             |
| Put a spoken command in the chat, or stop a turn   | No     | No                              | Yes                             | No                             |
| Confirm a card with a phrase                       | No     | The card's route decides        | The card's route decides        | No                             |
| List, enroll or revoke a Mac, choose its engine    | No     | No                              | Yes                             | No                             |
| Read the Macs on the Devices page                  | Yes    | Yes                             | Yes, with the network address   | `device_read`, with no address |

A shared device acts as its signed-in member: each voice near it can give that member's
commands.

### Time limits and retention

| Limit                                                | Value                                        | Constant                                                                                               |
| ---------------------------------------------------- | -------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Wake score, near wake, wake model after speech       | 0.995, 0.9, 2 s                              | `WAKE_THRESHOLD`, `NEAR_WAKE_SCORE`, `NEAR_SPEECH_MS`                                                  |
| End of a command, no speech, longest capture         | 0.8 s, 4 s, 14.96 s                          | `END_SILENCE_MS`, `NO_SPEECH_MS`, `CAPTURE_LIMIT_MS`                                                   |
| Shortest hold, tail after a release                  | 180 ms, 240 ms                               | `HOLD_MINIMUM_MS`, `HOLD_RELEASE_TAIL_MS`                                                              |
| Mac check, during a load, its timeout                | 30 s, 3 s, 3 s                               | `CHECK_MS`, `CHECK_WHILE_LOADING_MS`, `CHECK_TIMEOUT_MS`                                               |
| New grant margin, Mac voice wait, chat open wait     | 2 minutes, 5 s, 10 s                         | `GRANT_MARGIN_MS`, `SPEECH_DEADLINE_MS`, `OPEN_WAIT_MS`                                                |
| Grant, enrollment code, Mac counts as answering      | 10, 15, 8 minutes                            | `VOICE_GRANT_TTL_MS`, `CODE_TTL_MS`, `VOICE_MAC_HEARTBEAT_FRESH_MS`                                    |
| Heartbeat write when no reported field changed       | At most every 5 minutes                      | `MAC_HEARTBEAT_WRITE_MS`                                                                               |
| Audio, fallback body, commands for each member       | 15 s, 481,024 bytes, 60 in 10 minutes        | `VOICE_AUDIO_SECONDS_LIMIT`, `VOICE_BODY_BYTE_LIMIT`, `VOICE_REQUEST_LIMIT`, `VOICE_REQUEST_WINDOW_MS` |
| Open fallback call, vocabulary wait, Workers AI wait | 60 s, 800 ms, 20 s                           | `IN_FLIGHT_MS`, `VOCABULARY_WAIT_MS`, `CALL_DEADLINE_MS`                                               |
| Vocabulary cache, DNS record TTL                     | 5 minutes, 60 s                              | `CACHE_MS`, `RECORD_TTL_SECONDS`                                                                       |
| Phrase, refusals before a new phrase                 | 30 minutes, 5                                | `PHRASE_TTL_MS`, `REFUSALS_BEFORE_NEW_PHRASE`                                                          |
| Device counts, use rows, unused engine files         | 14 newest days with counts, 90 days, 14 days | `COUNT_DAYS`, `USE_RETENTION_MS`, `UNUSED_ENGINE_SECONDS`                                              |
| Mac heartbeat, vocabulary read, model unload         | 60 s, 5, 30 minutes                          | `DEFAULT_HEARTBEAT_SECONDS`, `VOCABULARY_SECONDS`, `DEFAULT_IDLE_UNLOAD_SECONDS`                       |
| Mac slots and queue wait: commands, voice            | 3 and 6 s, 2 and 5 s                         | `COMMAND_SLOTS`, `COMMAND_QUEUE_WAIT_SECONDS`, `ANSWER_SLOTS`, `QUEUE_WAIT_SECONDS`                    |
| Mac model answer, spoken answer text                 | 30 s, 1,000 characters                       | `ANSWER_TIMEOUT_SECONDS`, `SPEECH_TEXT_LIMIT`                                                          |
| Refusals before a wipe, certificate renewal          | 5, 30 days                                   | `REFUSALS_BEFORE_WIPE`, `RENEW_BEFORE_SECONDS`                                                         |

- The Mac and the Platform count the 60 commands separately. The Mac also counts spoken
  answers in their own window of the same size.
- The fallback admits one open call for each member and device. A second call within 60 s
  of an unfinished call gets `rate_limited` (429), also under the limit of 60.
- The end of a fallback call deletes the use rows of that Organisation that are older than
  90 days. A `voice_confirmation` row stays until the Organisation's purge.
- **End of an Organisation.** The archive cleanup revokes each Mac and tries to remove its
  DNS names. The purge repeats the removal, and it stops and tries again if DNS fails,
  because the voice rows hold the only list of the names. It then erases the three tables
  (`areas/organisation/server/data/onboarding-reconciliation.ts`).

### Information flow

- The transcript is the member's own input. It enters the turn through chat admission.
- The vocabulary holds names that every member reads from the viewer role up. It goes only
  to the Mac, to Workers AI and to the Portal's text check, so it adds no flow label.
- The code has no flow label and no destination check on the vocabulary. Plan 82 requires
  both before a restricted source joins the list.
- The Portal takes the Mac's text with no signature, so an enrolled Mac can read and
  change each transcript. The `voice_confirmation` row names the host and the engine of a
  match. A phrase covers only the four card kinds in "Spoken approvals".

### Boundaries

- **FND-05** owns chat messages. Voice adds only the `inputMode` part.
- **FND-06** owns the capability policy and approvals. A phrase replaces no step-up.
- **FND-07** owns information flow, and **FND-09** owns the agent tools and page context.
- **DEV-01** owns the Devices page, which only reads the Mac rows. **PRT-01** owns the
  Portal.
- **ENG-03** owns names.
- Plan 82B (commands with no wake phrase or key: the follow-up window, ambient mode and
  the speaker check) is removed. The owner no longer needs it (2026-12-10), and nothing
  of it is built.

**Out of scope.** Voice has no speaker verification, no voice step-up and no streaming
transcription. It does not transcribe Slack audio, and it runs no speech-to-text in the
browser. It uses no cloud speech provider other than Workers AI. No switch turns off the
fallback. `install.sh` refuses a machine that is not Apple silicon with macOS 14 or later.
The talk key works only while the page is in front.

## Open work

- **Real use.** No full shift ran in a shop. Real phones and tablets, shop Wi-Fi and
  routers, three bakers at one time and a microphone at 2 m are not proven.
- **Accuracy gates.** Real approval phrases with a mixer on are not measured. The wake
  limits are also open: 95% heard at 1 m, and at most one false wake in 8 hours.
- **Live checks.** On 2 December 2026 one command on each engine reached the chat on
  pantry.kiji.sh: Whisper on Workers AI (the Cloud choice), and Whisper and Qwen3-ASR on the
  shop Mac. Each was macOS speech played into the page's microphone stream, not a person's
  voice. The 6 s fallback limit at p95 is open.
- **Mac enrollment.** One Mac is enrolled on the Kiji stack: the owner's MacBook Pro, as
  `ab7e18cf3995.voice.kiji.sh` since 2 December 2026. Its engine is Whisper, and it keeps
  the Qwen3-ASR files for 14 days.
- **Local network prompt.** Chrome asks once for each origin before the Portal can reach
  the Mac's private address. Until a person allows it, each command uses the fallback, and
  the dialog does not say why.
- **Wake phrase.** The "Hey Sous Chef" model fails the macOS voice check of
  `scripts/plan-82-g04/compare.py` (53.3% heard against 66.5% for "Hey Satyr"), and no
  recording of real voices has scored it (`scripts/plan-82-g04/real-voices.py`). The
  owner's first wake in production worked. With the macOS voice Samantha, the model also
  wakes at full score on "hey, chef", "hey, soup chef", "hey, see chef", "hey, shoe shelf"
  and "hey, sue shell" (a measure of 2 December 2026), so a kitchen can give false wakes.
- **Qwen3-ASR as the default.** It needs a room-sound recording in a shop and a week of
  use. If it passes, the Platform writes Qwen3-ASR as the choice of each new Mac.
- **Japanese.** Commands work on a shop Mac with Whisper and through the fallback (see
  "Japanese commands"). Open: the Mac journey and the Chrome journey did not run with the
  Japanese steps (`run-journey.py` has them; this Mac has no Qwen3-ASR files, and the
  journey installs packages from the internet); a real browser's preflight with the
  language header against a real Mac is not seen; Qwen3-ASR is not measured in Japanese;
  the Mac's answer voice is English only; spoken approvals have no Japanese phrase bank
  and no near-miss measure; the fallback's speed in Tokyo is not measured; no real voice
  and no shop noise is measured. The browser's Japanese voice was not heard on a real
  device.
- **Small checks.** A real Fn key press and the talk key with a real microphone are open.
  So are Safari on a real iPhone or iPad and one spoken approval in the deployed Portal.
- **Fallback region.** Plan 82 found no page that names the Workers AI regions.
- **Smaller Macs.** Plan 82C measured the engines on an M4 Pro. A Mac with less memory is
  not measured.
- **Known faults in the code:**
  - A heartbeat 401 does not always mean a revoke. The Platform also answers 401 if the
    Organisation scope does not resolve, for example at a placement conflict, or if a
    `VOICE_DNS_*` setting is missing. After five such answers, an enrolled Mac deletes
    its files and needs a new enrollment.

- **Held button.** No finger on a real tablet has held it. The journey of Plan 220 uses a
  mouse and a macOS voice.

## Sources

- Plan 82 and Plan 82C. Where they differ from the code, this spec follows the code.
- Evidence in the archive: [Plan 82 Phase 0](https://github.com/seams-tech/pantry-history/blob/2cf5676a714978ce2887a78523b1b0f6c87a53a8/docs/evidence/plan-82-phase-0.md).
- E2E journeys in `workers/platform/tests/e2e/`: `voice-control.test.ts`,
  `devices-page.test.ts` and `device-agent.test.ts`.
- Journeys in `scripts/shop-voice/`: `run-journey.py` (the Mac), `run-portal-journey.py`
  (Chrome) and `run-safari-journey.py` (the iOS Simulator). Benches:
  `confidence-bench.py`, `phrase-bench.py`, `speech-gate.py`, and
  `scripts/plan-82-g04/compare.py`.
- The held button and the answer in place: `scripts/plan-220/run-browser.py`.
