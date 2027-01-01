"""The microphone and the speaker of the Mac. No sound goes to disk."""
import io
import queue
import subprocess
import time
import wave

from .ears import CHUNK, SAMPLE_RATE

# The newest sound matters. An older part leaves the queue when the models fall behind.
QUEUE_CHUNKS = 50
SILENT_MICROPHONE_SECONDS = 5
# macOS gives exact zeros to a program that may not use the microphone. A real microphone never does.
ZERO_CHUNKS = 375
# The sound of the speaker reaches the microphone a moment after the last sample.
ECHO_SECONDS = 0.25
SYSTEM_VOICES = {"en": "Samantha", "ja": "Kyoko"}
SAY_LIMIT_SECONDS = 90
CHIME_HZ = 880
CHIME_SECONDS = 0.12


class MicrophoneStopped(Exception):
    pass


class Microphone:
    def __init__(self) -> None:
        self._chunks: queue.Queue = queue.Queue(QUEUE_CHUNKS)

    def _take(self, data, _frames, _time, _status) -> None:
        if self._chunks.full():
            try:
                self._chunks.get_nowait()
            except queue.Empty:
                pass
        self._chunks.put_nowait(data[:, 0].copy())

    def chunks(self):
        import sounddevice
        with sounddevice.InputStream(samplerate=SAMPLE_RATE, blocksize=CHUNK, channels=1, dtype="float32",
                                     callback=self._take):
            zeros = 0
            while True:
                try:
                    chunk = self._chunks.get(timeout=SILENT_MICROPHONE_SECONDS)
                except queue.Empty:
                    raise MicrophoneStopped from None
                zeros = 0 if chunk.any() else zeros + 1
                if zeros >= ZERO_CHUNKS:
                    raise MicrophoneStopped
                yield chunk

    def skip(self) -> None:
        """Drops what the microphone took while the speaker spoke."""
        time.sleep(ECHO_SECONDS)
        while not self._chunks.empty():
            self._chunks.get_nowait()


class Speaker:
    def chime(self) -> None:
        import numpy as np
        import sounddevice
        at = np.arange(int(SAMPLE_RATE * CHIME_SECONDS)) / SAMPLE_RATE
        sounddevice.play(0.2 * np.sin(2 * np.pi * CHIME_HZ * at) * np.hanning(len(at)), SAMPLE_RATE)

    def play(self, data: bytes) -> None:
        import numpy as np
        import sounddevice
        with wave.open(io.BytesIO(data)) as voice:
            samples = np.frombuffer(voice.readframes(voice.getnframes()), dtype="<i2")
            sounddevice.play(samples, voice.getframerate(), blocking=True)

    def system_voice(self, text: str, language: str) -> None:
        # The text goes through a pipe, because each user of the Mac can read the arguments of a program.
        try:
            subprocess.run(["/usr/bin/say", "-v", SYSTEM_VOICES[language], "-f", "-"], input=text, text=True, check=False,
                           timeout=SAY_LIMIT_SECONDS)
        except subprocess.TimeoutExpired:  # The speech service of macOS hangs now and then.
            print("The system voice did not finish.", flush=True)
