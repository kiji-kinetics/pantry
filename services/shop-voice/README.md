# Kiji Pantry shop voice

The Mac end of Portal voice control (Plan 82).
It transcribes a spoken command with a speech engine in the shop: Whisper large-v3-turbo with MLX, or
Qwen3-ASR 1.7B when a manager chooses it. The Portal sends the audio directly to this Mac. The Platform never calls the Mac and never receives
audio from it. When a manager pairs the Mac as a kitchen device, the Mac also listens itself and sends the text of each command to the Platform
([Voice with no open page](#voice-with-no-open-page)).

## Install

A manager starts an enrollment in the Portal, which gives a one-time code. Run the command on
the Mac, in the account that stays signed in. It needs Apple silicon and macOS 14 or later, and
no administrator.

```bash
curl -fsSL https://<origin>/shop-voice/install.sh | sh -s -- --origin https://<origin> --organisation <id> --mac <id> --code=<code> --accept-letsencrypt-terms
```

Write the code after `--code=`, as the Portal does. A code can start with `-`, and the
enroll command then reads it as a value, not as an option.

The Worker serves the script from the Portal's assets. `pack.mjs` writes it at the Portal build.
The flag accepts the Let's Encrypt subscriber agreement, for the certificate of the Mac's name.
The Whisper model has the MIT licence, and the Kokoro voice has the Apache-2.0 licence. The service
downloads them after enrollment (1.7 GB).

The service is a `launchd` job in the person's session. After a restart of the Mac, that person
must sign in, so turn on automatic login. If the macOS firewall is on, allow incoming connections
for the service. To read the state of the service:

```bash
~/.pantry-voice/bin/pantry-voice status
```

To remove the service, run this command, and then revoke the Mac in the Portal. A revocation
alone stops the service and deletes its model, certificate and credential.

```bash
~/.pantry-voice/bin/pantry-voice uninstall
```

To update an enrolled Mac to the version that the deployed Worker serves, run this command. The Mac
keeps its name, certificate, credential and model. A Mac from before 0.4.0 moves Whisper's files into
the engine's own folder at its next start, so it downloads nothing again.

```bash
curl -fsSL https://<origin>/shop-voice/install.sh | sh -s -- --update
```

## Speech engines

Each engine is one module in `shop_voice/engines/`, behind the `SpeechEngine` interface: its file
pins, its load and unload, and `hear`, which returns the text after the engine's own noise rule
(Plan 82C). The ids are those of the catalogue in
`packages/control-api/src/voice-engines.ts`. Each engine keeps its files in `~/.pantry-voice/model/<id>/`.
`ModelHost` (`model_host.py`) loads, unloads and queues the engine and the answer voice alike. The
Portal's text check drops the rest of what an engine invents on noise, for every engine.

## Command languages

Since version 0.6.0, a command names its language in the request header `x-pantry-voice-language`:
`en` or `ja`. A request with no header is English, as each request was before. `GET /health` lists the
languages that the Mac's engine takes in the response header `x-pantry-voice-languages`, for example
`en, ja`, and the Portal sends a Japanese command only to a Mac that lists `ja`. The list is not in
the body of the answer: a Portal tab from before 0.6.0 reads that body with a closed shape, and a new
field would make the tab send each command to the cloud until a reload. Each engine names its
languages (`languages` in its module): Whisper takes English and Japanese, and Qwen3-ASR takes
English only, because nobody measured it on Japanese commands. The lists must agree with
`macLanguages` in `packages/control-api/src/voice-engines.ts`. The spoken answers stay English.

A language that is not `en` or `ja` gets the refusal `language_invalid` (400). A language that the
engine does not take gets `language_unsupported` (409), and the Portal then uses the fallback.

A new Mac runs Whisper. An owner or admin chooses another engine for each Mac in the Portal's voice
control dialog, and the Platform names the choice in each heartbeat answer (`engine_choice.py`). The
Mac then downloads the engine's files (Qwen3-ASR: 4.1 GB, Apache-2.0 licence), answers with its old
engine until they are complete, and changes engine. Only one engine is in memory: Qwen3-ASR needs
5.0 GB, against 2.5 GB for Whisper. The old engine's files stay for 14 days with no use, so a change
back needs no download. The Mac records its engine in `~/.pantry-voice/engine` and starts with it.

## Spoken answers

The Portal sends the text of a short answer to `POST /speech`, and the Mac answers with a WAV file in
the Kokoro `af_heart` voice. The text goes to no disk and no log. If the Mac does not answer, the
Portal uses the browser's voice. Phonemes come from misaki with no espeak-ng, because espeak-ng has
the GPL. Words outside misaki's lexicon use the letter rules in `speech.py`, so they sound rough.

## Voice with no open page

Since version 0.7.0, the Mac can be a kitchen device of its own: a microphone and a speaker, with no
browser and no person signed in. It is off until an owner or admin pairs it. Run this command on the Mac.
It shows a code for the page Settings, "Kitchen screens":

```bash
~/.pantry-voice/bin/pantry-voice listen --language en
```

`--language ja` makes the Mac take and speak Japanese. `listen --off` turns the microphone off. Remove the
Mac on the same page: the Mac then forgets its session and stops.

- **What it hears.** `ears.py` waits for "Hey Sous Chef" with the wake phrase model of the Portal, at the
  same limits. It then takes one command, until the person is quiet. Nothing before the wake phrase
  reaches the speech engine, and no sound goes to a disk or a log. If Pantry asks something (a phrase, a
  number, yes or no), the next sentence needs no wake phrase.
- **What it may do.** The Mac has the session of a paired kitchen screen, so it has those rights and no
  others: short commands, the baking decisions, "Undo that" and "Read my cards". Each voice near it is the
  kitchen. A question for an agent needs a page or a phone.
- **How it speaks.** English uses the Kokoro voice, and Japanese uses the Kyoko voice of macOS. The text
  goes to that voice through a pipe, not as an argument that other programs can read.
- **The microphone of macOS.** macOS gives a microphone only to an app with a name. So `launchd.py` builds
  the small app `KijiPantryVoice.app` in `~/.pantry-voice` for a paired Mac. At the first use macOS asks
  one time; allow it. If the Mac gets no sound, the log names the place in System Settings.
- **Memory.** The speech engine of a paired Mac stays in memory (Whisper: 2.5 GB), because a command can
  come at any time.

## Change a package

Edit `requirements.in`, then run `./lock.sh`. The install takes only the hashes in
`requirements.lock`.

## Test

The journey runs the real install, `launchd`, Whisper and Platform routes on this Mac, against a
local Worker. It needs a speech bench with the model snapshot. The
results go to `output/shop-voice/journey-results.json`.

```bash
python3 scripts/shop-voice/run-journey.py
```

The Portal journey also drives real Chrome from the microphone input to the chat. Run
`pnpm portal:build` first. It needs Playwright 1.64.1 or later, because 1.55 holds
`audioWorklet.addModule` forever. The results go to `output/shop-voice/portal-journey-results.json`.

```bash
PLAYWRIGHT_MODULE=<Playwright package folder> python3 scripts/shop-voice/run-portal-journey.py
```

The journey of the kitchen device has no browser. `say` speaks each command, and the real wake phrase
model, Whisper and Platform routes do the work, first in English and then in Japanese. Only the
microphone and the speaker are stand-ins. Run it with the packages of `requirements.lock`. The results go
to `output/shop-voice/kitchen-mac-journey-results.json`.

```bash
~/.pantry-voice/venv/bin/python scripts/shop-voice/run-kitchen-mac-journey.py
```
