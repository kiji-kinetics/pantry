"""Voice with no open page: the Mac hears the wake phrase, and Pantry answers through its speaker.

Each voice near the Mac is the kitchen. So a command has the rights of a paired kitchen screen, and a
question for the agent needs a page or a phone. No audio and no text goes to a disk or a log.
"""
import threading
import time
from concurrent.futures import TimeoutError as FutureTimeout
from typing import Callable

from . import platform_api
from .ears import Ears
from .kitchen import Kitchen, forget_session
from .model_files import ModelFiles
from .model_host import Busy, ModelHost, ModelNotReady
from .server import ANSWER_TIMEOUT_SECONDS
from .sound import Microphone, MicrophoneStopped, Speaker

REOPEN_SECONDS = 5
RENEW_SECONDS = 12 * 60 * 60
LOAD_WAIT_SECONDS = 30
MICROPHONE_HINT = ("the microphone gives no sound. Allow Kiji Pantry Voice in System Settings, Privacy & Security, "
                   "Microphone.")

WORDS = {
    "short_commands": {
        "en": "Say a short command here. Ask a question in Pantry on your phone.",
        "ja": "ここでは短いコマンドを言ってください。質問はスマートフォンのPantryでどうぞ。",
    },
    "no_answer": {
        "en": "Pantry did not answer. Look at the page before you try again.",
        "ja": "Pantryから応答がありません。もう一度行う前に、ページで確認してください。",
    },
    "off": {
        "en": "Voice control is off. An owner can turn it on in Pantry.",
        "ja": "音声操作はオフです。オーナーがPantryでオンにできます。",
    },
    "not_ready": {
        "en": "I am not ready yet. Say that again in a minute.",
        "ja": "まだ準備ができていません。1分ほど待ってから、もう一度言ってください。",
    },
    "engine_language": {
        "en": "The speech engine of this Mac does not take English. Choose Whisper in Pantry.",
        "ja": "このMacの音声認識エンジンは日本語に対応していません。PantryでWhisperを選んでください。",
    },
}


class LanguageNotTaken(Exception):
    pass


class KitchenListener:
    def __init__(self, kitchen: Kitchen, files: ModelFiles, transcription: ModelHost, speech: ModelHost,
                 vocabulary: Callable[[], tuple[str, ...]], microphone: Microphone, speaker: Speaker) -> None:
        self._kitchen = kitchen
        self._files = files
        self._transcription = transcription
        self._speech = speech
        self._vocabulary = vocabulary
        self._microphone = microphone
        self._speaker = speaker
        self._renewed_at: float | None = None
        self.ended = threading.Event()

    def start(self) -> None:
        threading.Thread(target=self._run, name="kitchen", daemon=True).start()

    def keep(self) -> None:
        """Keeps the models in memory and the session alive. The service calls it at each heartbeat."""
        if self.ended.is_set():
            return
        self._transcription.check()
        if self._kitchen.language == "en":
            self._speech.check()
        if self._renewed_at is None or time.monotonic() - self._renewed_at >= RENEW_SECONDS:
            try:
                self._kitchen.keep()
                self._renewed_at = time.monotonic()
            except platform_api.PlatformRefused as refused:
                self._end_if_removed(refused)

    def _end_if_removed(self, refused: platform_api.PlatformRefused) -> bool:
        if refused.status != 401:
            return False
        if not self.ended.is_set():
            forget_session()
            print("A manager removed this kitchen device. The microphone is off.", flush=True)
            self.ended.set()
        return True

    def _run(self) -> None:
        self._files.ready.wait()
        ears = Ears(self._files.folder)
        last_problem = None
        while not self.ended.is_set():
            try:
                for chunk in self._microphone.chunks():
                    if self.ended.is_set():
                        return
                    self._hear(ears, chunk)
                    last_problem = None
            except Exception as error:  # A microphone that someone unplugs comes back.
                problem = MICROPHONE_HINT if isinstance(error, MicrophoneStopped) else type(error).__name__
                if problem != last_problem:
                    print(f"Kitchen voice waits: {problem}", flush=True)
                    last_problem = problem
                ears.listen()
                time.sleep(REOPEN_SECONDS)

    def _hear(self, ears: Ears, chunk) -> None:
        heard = ears.accept(chunk)
        if heard is None or heard.kind == "nothing":
            return
        if heard.kind == "wake":
            self._speaker.chime()
            return
        if self._answer(heard.samples):
            self._microphone.skip()
            if self._kitchen.asks:
                ears.listen_for_answer()

    def _answer(self, samples) -> bool:
        language = self._kitchen.language
        try:
            text, engine = self._transcribe(samples, language)
        except (Busy, FutureTimeout, ModelNotReady):
            self._speak(WORDS["not_ready"][language])
            return True
        except LanguageNotTaken:
            self._speak(WORDS["engine_language"][language])
            return True
        if text == "":
            return False
        try:
            answer = self._kitchen.say(text, engine)
        except platform_api.PlatformRefused as refused:
            if self._end_if_removed(refused):
                return False
            self._speak(WORDS["off" if refused.code == "voice_disabled" else "no_answer"][language])
            return True
        except (OSError, platform_api.PlatformAnswerInvalid):
            self._speak(WORDS["no_answer"][language])
            return True
        self._speak(answer["speech"] if answer.get("heard") is True else WORDS["short_commands"][language])
        return True

    def _transcribe(self, samples, language: str) -> tuple[str, str]:
        def hear(engine) -> tuple[str, str]:
            if language not in engine.languages:
                raise LanguageNotTaken
            return engine.hear(samples, self._vocabulary(), language), engine.id

        self._transcription.check()
        deadline = time.monotonic() + LOAD_WAIT_SECONDS
        while self._transcription.model_state == "loading" and time.monotonic() < deadline:
            time.sleep(0.2)
        return self._transcription.run(hear).result(ANSWER_TIMEOUT_SECONDS)

    def _speak(self, text: str) -> None:
        language = self._kitchen.language
        if language == "en":
            try:
                self._speech.check()
                sound = self._speech.run(lambda voice: voice.read(text)).result(ANSWER_TIMEOUT_SECONDS)
            except (Busy, FutureTimeout, ModelNotReady):
                pass
            else:
                self._speaker.play(sound)
                return
        self._speaker.system_voice(text, language)
