"""The wake phrase and the end of a command, on the audio of a microphone.

The models and the numbers are those of the Portal (surfaces/voice/ui/features/voice/wake-worker.ts). The
Mac takes the four files from the Platform, which also serves them to a browser. No audio leaves this module
before the wake phrase.
"""
from collections import deque
from dataclasses import dataclass, field
from pathlib import Path
from typing import Literal

from .model_files import FileSet

SAMPLE_RATE = 16_000
CHUNK = 1280
CHUNK_MS = 80
MEL_OVERLAP = 480
MEL_BINS = 32
MEL_WINDOW = 76
EMBEDDING_WINDOW = 16
WAKE_THRESHOLD = 0.995
RING_CHUNKS = 25
VAD_WINDOW = 512
VAD_CONTEXT = 64
VAD_SPEECH = 0.5
VAD_SILENCE = 0.35
NEAR_SPEECH_MS = 2_000
WAKE_TAIL_MS = 320
END_SILENCE_MS = 800
NO_SPEECH_MS = 4_000
# A person who answers a question first listens to its end and then reads a phrase back.
NO_ANSWER_MS = 8_000
CAPTURE_LIMIT_MS = 14_960

WAKE_FILES = (
    ("silero_vad.onnx", 2_327_524, "2623a2953f6ff3d2c1e61740c6cdb7168133479b267dfef114a4a3cc5bdd788f"),
    ("melspectrogram.onnx", 1_087_958, "ba2b0e0f8b7b875369a2c89cb13360ff53bac436f2895cced9f479fa65eb176f"),
    ("embedding_model.onnx", 1_326_578, "70d164290c1d095d1d4ee149bc5e00543250a7316b59f31d056cff7bd3075c1f"),
    ("hey_sous_chef.onnx", 411_986, "3a0c6e3b514d35582db128d0f4bb4cd01036d62ab7e0a78b47e5cddc04a230ea"),
)


def wake_files(origin: str) -> FileSet:
    return FileSet(base_url=origin, revision="voice", files=WAKE_FILES)


@dataclass(frozen=True)
class Heard:
    kind: Literal["wake", "command", "nothing"]
    samples: object = None


@dataclass
class _Capture:
    wait_ms: int
    tail_ms: int
    chunks: list = field(default_factory=list)
    elapsed_ms: int = 0
    speech_seen: bool = False
    silence_ms: int = 0


class Ears:
    def __init__(self, folder: Path) -> None:
        import numpy as np
        import onnxruntime

        options = onnxruntime.SessionOptions()
        options.intra_op_num_threads = 1
        options.inter_op_num_threads = 1
        self._vad, self._mel, self._embedding, self._wake = (
            onnxruntime.InferenceSession(str(folder / name), options, providers=["CPUExecutionProvider"])
            for name, _, _ in WAKE_FILES)
        self._mel_input = self._mel.get_inputs()[0].name
        self._embedding_input = self._embedding.get_inputs()[0].name
        self._np = np
        self._vad_state = np.zeros((2, 1, 128), dtype=np.float32)
        self._vad_context = np.zeros(VAD_CONTEXT, dtype=np.float32)
        self._vad_rest = np.zeros(0, dtype=np.float32)
        self._ring: deque = deque(maxlen=RING_CHUNKS)
        self._since_speech_ms = NEAR_SPEECH_MS
        self._near_speech = False
        self._capture: _Capture | None = None
        self._reset_wake()

    def _reset_wake(self) -> None:
        np = self._np
        self._before = np.zeros(MEL_OVERLAP, dtype=np.float32)
        self._mels = np.zeros((0, MEL_BINS), dtype=np.float32)
        self._embeddings: deque = deque(maxlen=EMBEDDING_WINDOW)

    def listen(self) -> None:
        """Waits for the wake phrase."""
        self._capture = None
        self._near_speech = False
        self._reset_wake()

    def listen_for_answer(self) -> None:
        """Takes the next words with no wake phrase."""
        self._capture = _Capture(wait_ms=NO_ANSWER_MS, tail_ms=0)

    def accept(self, chunk) -> Heard | None:
        speech = self._speech(chunk)
        if self._capture is not None:
            return self._take(self._capture, chunk, speech)
        self._ring.append(chunk)
        self._since_speech_ms = 0 if speech >= VAD_SPEECH else self._since_speech_ms + CHUNK_MS
        if self._since_speech_ms >= NEAR_SPEECH_MS:
            if self._near_speech:
                self._reset_wake()
            self._near_speech = False
            return None
        parts = [chunk] if self._near_speech else list(self._ring)
        self._near_speech = True
        if not any(self._wake_score(part) >= WAKE_THRESHOLD for part in parts):
            return None
        self._ring.clear()
        self._capture = _Capture(wait_ms=NO_SPEECH_MS, tail_ms=WAKE_TAIL_MS)
        return Heard("wake")

    def _take(self, capture: _Capture, chunk, speech: float) -> Heard | None:
        capture.chunks.append(chunk)
        capture.elapsed_ms += CHUNK_MS
        if capture.elapsed_ms > capture.tail_ms:
            if speech >= VAD_SPEECH:
                capture.speech_seen = True
                capture.silence_ms = 0
            elif capture.speech_seen and speech < VAD_SILENCE:
                capture.silence_ms += CHUNK_MS
        finished = capture.silence_ms >= END_SILENCE_MS or capture.elapsed_ms >= CAPTURE_LIMIT_MS
        if capture.speech_seen and finished:
            self.listen()
            return Heard("command", self._np.concatenate(capture.chunks))
        if not capture.speech_seen and capture.elapsed_ms >= capture.wait_ms:
            self.listen()
            return Heard("nothing")
        return None

    def _speech(self, chunk) -> float:
        np = self._np
        samples = np.concatenate([self._vad_rest, chunk])
        highest = 0.0
        at = 0
        while at + VAD_WINDOW <= len(samples):
            window = samples[at:at + VAD_WINDOW]
            score, self._vad_state = self._vad.run(["output", "stateN"], {
                "input": np.concatenate([self._vad_context, window])[None],
                "state": self._vad_state,
                "sr": np.array(SAMPLE_RATE, dtype=np.int64),
            })
            self._vad_context = window[-VAD_CONTEXT:]
            highest = max(highest, float(score[0, 0]))
            at += VAD_WINDOW
        self._vad_rest = samples[at:]
        return highest

    def _wake_score(self, chunk) -> float:
        np = self._np
        heard = np.concatenate([self._before, chunk * 32767]).astype(np.float32)
        self._before = heard[CHUNK:]
        mel = self._mel.run(None, {self._mel_input: heard[None]})[0].reshape(-1, MEL_BINS) / 10 + 2
        self._mels = np.concatenate([self._mels, mel.astype(np.float32)])[-MEL_WINDOW:]
        if len(self._mels) < MEL_WINDOW:
            return 0.0
        embedded = self._embedding.run(None, {self._embedding_input: self._mels[None, :, :, None]})[0]
        self._embeddings.append(embedded.reshape(-1))
        if len(self._embeddings) < EMBEDDING_WINDOW:
            return 0.0
        return float(self._wake.run(["score"], {"input": np.stack(self._embeddings)[None]})[0].reshape(-1)[0])
