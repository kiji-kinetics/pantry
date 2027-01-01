#!/usr/bin/env python3
"""The journey of a shop Mac that listens with no open page (Plan 200, wave 6).

A manager pairs the Mac as a kitchen device. Then real speech from macOS goes through the real wake phrase
model, the real Whisper and the Platform's real routes on a local Worker. The microphone plays the speech,
and the speaker records the answer: these two are the only stand-ins. It loads Whisper from the Hugging Face
cache of this Mac. The results go to output/shop-voice/kitchen-mac-journey-results.json.
"""
import importlib.util
import json
import os
from pathlib import Path
import queue
import re
import shutil
import sys
import tempfile
import threading
import time
import traceback

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("shop_voice_journey", ROOT / "scripts/shop-voice/run-journey.py")
journey = importlib.util.module_from_spec(spec)
spec.loader.exec_module(journey)

WORK = Path(tempfile.mkdtemp(prefix="shop-voice-kitchen-")).resolve()
os.environ["PANTRY_VOICE_HOME"] = str(WORK / "home")

import numpy as np  # noqa: E402

from shop_voice import kitchen, state  # noqa: E402
from shop_voice.ears import CHUNK, SAMPLE_RATE, wake_files  # noqa: E402
from shop_voice.engines import new_engine, samples_of  # noqa: E402
from shop_voice.listener import WORDS, KitchenListener  # noqa: E402
from shop_voice.model_files import ModelFiles  # noqa: E402
from shop_voice.model_host import ModelHost  # noqa: E402
from shop_voice.speech import VOICE_FILES, AnswerVoice  # noqa: E402

WAKE_PHRASE = json.loads((ROOT / "scripts/shop-voice/wake-phrase.json").read_text())
VOICES = {"en": "Samantha", "ja": "Kyoko"}
ANSWER_SECONDS = 30
transcript: list[dict] = []


class Room:
    """The sound near the Mac. It plays what a person says, with silence around it."""

    def __init__(self) -> None:
        self._sounds: queue.Queue = queue.Queue()

    def _play(self, samples) -> None:
        quiet = np.zeros(SAMPLE_RATE, dtype=np.float32)
        sound = np.concatenate([quiet, samples, quiet, quiet])
        sound = sound[:len(sound) // CHUNK * CHUNK] + np.random.default_rng(6).normal(0, 1e-4, len(sound) // CHUNK * CHUNK)
        for chunk in sound.astype(np.float32).reshape(-1, CHUNK):
            self._sounds.put(chunk)

    def say(self, language: str, words: str, wake: bool) -> None:
        said = [samples_of(journey.speech(words, WORK, VOICES[language]))]
        if wake:
            said.insert(0, np.zeros(SAMPLE_RATE // 4, dtype=np.float32))
            said.insert(0, samples_of(journey.speech(WAKE_PHRASE["said"], WORK, WAKE_PHRASE["voice"])))
        self._play(np.concatenate(said))

    def chunks(self):
        while True:
            yield self._sounds.get()

    def skip(self) -> None:
        while not self._sounds.empty():
            self._sounds.get_nowait()

    def quiet(self) -> None:
        while not self._sounds.empty():
            time.sleep(0.05)
        time.sleep(0.5)


class Loudspeaker:
    def __init__(self) -> None:
        self.answers: queue.Queue = queue.Queue()
        self.chimes = 0

    def chime(self) -> None:
        self.chimes += 1

    def system_voice(self, text: str, language: str) -> None:
        self.answers.put(text)


def pair(owner, language: str) -> tuple[kitchen.KitchenSession, str]:
    codes: queue.Queue = queue.Queue()
    sessions: queue.Queue = queue.Queue()
    threading.Thread(target=lambda: sessions.put(kitchen.pair(journey.PLATFORM, language, codes.put)), daemon=True).start()
    status, body = owner.call("POST", "operations/kitchen_screen.pair",
                              {"input": {"code": codes.get(timeout=20), "name": f"Shop Mac {language}"}})
    journey.require(status == 200 and "outcome" in body, f"pair: {status} {body}")
    session = sessions.get(timeout=20)
    journey.require(session is not None, "The code expired.")
    kitchen.save_session(session)
    return session, body["outcome"]["screenId"]


class ObservedListener(KitchenListener):
    """The listener goes on after an error. The journey stops at the first one."""

    error: str | None = None
    written = ""

    def _transcribe(self, samples, language: str) -> tuple[str, str]:
        self.written, engine = super()._transcribe(samples, language)
        return self.written, engine

    def _hear(self, ears, chunk) -> None:
        try:
            super()._hear(ears, chunk)
        except Exception:
            self.error = traceback.format_exc()
            raise


class Scene:
    def __init__(self, owner, organisation_id: str, language: str, whisper: ModelHost) -> None:
        self.language = language
        self.room = Room()
        self.speaker = Loudspeaker()
        voice_files = ModelFiles(WORK / "no-voice", VOICE_FILES)
        ears = ModelFiles(state.wake_dir(), wake_files(journey.PLATFORM))
        ears.start()
        session, self.screen_id = pair(owner, language)
        self.listener = ObservedListener(
            kitchen.Kitchen(journey.PLATFORM, organisation_id, session), ears, whisper,
            ModelHost(AnswerVoice(), voice_files, 600, label="Answer voice", slots=1, queue_wait_seconds=5),
            lambda: ("Financier", "Madeleine"), self.room, self.speaker)
        self.listener.keep()
        self.listener.start()

    def say(self, words: str, wake: bool = False) -> str:
        begun = time.monotonic()
        self.room.say(self.language, words, wake)
        journey.wait_for(f"an answer to {words}", lambda: self.listener.error or not self.speaker.answers.empty(),
                         ANSWER_SECONDS, 0.05)
        journey.require(self.listener.error is None, self.listener.error)
        heard = self.speaker.answers.get()
        transcript.append({"language": self.language, "wakePhrase": wake, "said": words, "written": self.listener.written,
                           "heard": heard,
                           "seconds": round(time.monotonic() - begun, 1)})
        print(f"  {'[wake] ' if wake else ''}{words} [{self.listener.written}] -> {heard}", flush=True)
        return heard

    def talk(self, words: str) -> None:
        self.room.say(self.language, words, False)
        self.room.quiet()
        journey.require(self.speaker.answers.empty() and self.speaker.chimes == 0,
                        "The Mac answered talk with no wake phrase.")


SCENES = {
    "en": {
        "products": ("Financier", "Madeleine"),
        "talk": "We baked twenty four croissants, and the oven is still hot.",
        "cards": "Read my cards.", "number": "Number {}.", "digits": ("one", "two", "three"),
        "phrase": r"say: (confirm change [a-z ]+)\.", "approved": "The counter level is 36 pieces now.", "no": "No.",
        "left": "Nothing changed.", "none": "No card waits for you.",
        "question": "What were the sales of yesterday?",
    },
    "ja": {
        "products": ("Brioche", "Canele"),
        "talk": "クロワッサンを二十四個焼きました。オーブンはまだ熱いです。",
        "cards": "承認待ちを読んで。", "number": "{}番。", "digits": ("1", "2", "3"),
        "phrase": r"「(変更を確認[ 0-9]+)」", "approved": "店頭の目安を36個にしました。", "no": "いいえ。",
        "left": "何も変更していません。", "none": "承認待ちのカードはありません。",
        "question": "昨日の売上はいくらでしたか。",
    },
}


def place_of(listed: str, product: str) -> int:
    return int(re.search(rf"(\d): [^:]*{product}", listed)[1]) - 1


def levels(owner) -> dict[str, int]:
    status, body = owner.call("GET", "bakes")
    journey.require(status == 200, f"bakes: {status} {body}")
    return {level["productName"]: level["levelPieces"] for level in body["levels"]}


def set_level(owner, product: str, pieces: int) -> None:
    status, body = owner.call("POST", "operations/bake_level.set", {"input": {
        "inventoryItemId": item_of(product), "levelPieces": pieces, "productName": product, "piecesPerGroup": 12,
        "baker": {"kind": "hand"}, "decideBy": None, "limit": None, "day": None, "expectedRevision": 0}})
    journey.require(status == 200 and "outcome" in body, f"level: {status} {body}")


def item_of(product: str) -> str:
    return f"inventory_{product.lower()}"


def main() -> None:
    backend = None
    try:
        journey.require(journey.snapshot(journey.ENGINE).is_dir(), "The Hugging Face cache has no Whisper.")
        backend = journey.start_worker(WORK, "kitchen-mac")
        setup = journey.post("/test/setup")
        organisation_id = setup["organisationId"]
        owner = journey.Member("Owner", organisation_id)
        files = ModelFiles(journey.snapshot(journey.ENGINE), journey.ENGINE.files)
        files.start()
        whisper = ModelHost(new_engine(), files, 600, label="Speech engine", slots=3, queue_wait_seconds=6)
        for language, words in SCENES.items():
            if language not in sys.argv[1:] and len(sys.argv) > 1:
                continue
            approved, refused = words["products"]
            for product in (approved, refused):
                set_level(owner, product, 48)
                journey.post(f"/test/bake-level?item={item_of(product)}&pieces=36")
            scene = Scene(owner, organisation_id, language, whisper)
            scene.talk(words["talk"])
            listed = scene.say(words["cards"], wake=True)
            card = scene.say(words["number"].format(words["digits"][place_of(listed, approved)]))
            journey.require(approved in card and "36" in card, f"read back: {card}")
            phrase = re.search(words["phrase"], card)[1]
            journey.require(words["approved"] in scene.say(phrase), "The phrase did not change the level.")
            journey.require(refused in scene.say(words["cards"], wake=True), "The second card was not read.")
            journey.require(words["left"] in scene.say(words["no"]), "No did not refuse the card.")
            journey.require(words["none"] in scene.say(words["cards"], wake=True), "A card still waits.")
            journey.require(WORDS["short_commands"][language] == scene.say(words["question"], wake=True),
                            "A shared device answered a question.")
            pieces = levels(owner)
            journey.require(pieces[approved] == 36 and pieces[refused] == 48, f"levels: {pieces}")
            journey.step(f"the kitchen decides two cards by voice, in {language}", levels=pieces)

            status, body = owner.call("POST", "operations/kitchen_screen.remove", {"input": {"screenId": scene.screen_id}})
            journey.require(status == 200, f"remove: {status} {body}")
            scene.room.say(language, words["cards"], True)
            journey.require(scene.listener.ended.wait(ANSWER_SECONDS), "A removed Mac still listens.")
            journey.require(kitchen.load_session() is None and scene.speaker.answers.empty(), "A removed Mac kept its session.")
            journey.step(f"a removed Mac turns its microphone off, in {language}")
        journey.results["transcript"] = transcript
        (journey.ARTIFACTS / "kitchen-mac-journey-results.json").write_text(
            json.dumps({"status": "passed", **journey.results}, indent=1, ensure_ascii=False))
        print("PASS the kitchen Mac journey", flush=True)
    finally:
        if backend is not None:
            journey.stop(backend)
        shutil.rmtree(WORK, ignore_errors=True)


if __name__ == "__main__":
    sys.exit(main())
