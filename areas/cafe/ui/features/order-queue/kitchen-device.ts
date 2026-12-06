import React from "react";

/**
 * What the kitchen screen needs from its tablet: the full screen, a screen that
 * does not sleep, and a sound. A browser gives the full screen and the sound
 * only after a touch. `start` runs when the screen opens, which a tap does. A
 * screen that opened from its address gets them at its first touch.
 */
type KitchenDevice = Readonly<{
  start: (screen: HTMLElement | null) => void;
  /** One sound for the new orders of one read. */
  chime: () => void;
  /**
   * A touch lets a sound play again after the tablet slept, and it gives the
   * full screen if the browser refused it before.
   */
  touched: () => void;
}>;

/** Two short notes, the second one higher. */
const NOTES = [
  { hertz: 660, at: 0 },
  { hertz: 880, at: 0.16 },
] as const;
const NOTE_SECONDS = 0.32;
const LOUDNESS = 0.5;

export function useKitchenDevice(): KitchenDevice {
  const audio = React.useRef<AudioContext | null>(null);
  const lock = React.useRef<WakeLockSentinel | null>(null);
  const started = React.useRef(false);
  // The element that still waits for the full screen. After one success it
  // waits no more: a person who leaves the full screen stays out of it.
  const waits = React.useRef<HTMLElement | null>(null);

  const fill = React.useCallback((): void => {
    const screen = waits.current;
    if (screen === null || document.fullscreenElement !== null) return;
    // An iPhone has no full screen for a page.
    if (screen.requestFullscreen === undefined) {
      waits.current = null;
      return;
    }
    void screen
      .requestFullscreen()
      .then(() => {
        waits.current = null;
      })
      .catch(ignore);
  }, []);

  const keepAwake = React.useCallback(async (): Promise<void> => {
    if (!started.current || document.hidden || !("wakeLock" in navigator))
      return;
    if (lock.current !== null && !lock.current.released) return;
    try {
      lock.current = await navigator.wakeLock.request("screen");
      // The screen closed while the browser answered.
      if (!started.current) void lock.current.release();
    } catch {
      // The tablet is low on power, or it refuses. The screen still works.
    }
  }, []);

  React.useEffect(() => {
    const shown = (): void => void keepAwake();
    document.addEventListener("visibilitychange", shown);
    return () => {
      document.removeEventListener("visibilitychange", shown);
      started.current = false;
      waits.current = null;
      void lock.current?.release().catch(ignore);
      void audio.current?.close().catch(ignore);
      audio.current = null;
      if (document.fullscreenElement !== null)
        void document.exitFullscreen().catch(ignore);
    };
  }, [keepAwake]);

  return React.useMemo(
    () => ({
      start: (screen) => {
        started.current = true;
        audio.current ??= new AudioContext();
        void audio.current.resume().catch(ignore);
        void keepAwake();
        waits.current = screen;
        fill();
      },
      chime: () => {
        if (audio.current !== null) void play(audio.current).catch(ignore);
      },
      touched: () => {
        if (audio.current !== null && audio.current.state !== "running")
          void audio.current.resume().catch(ignore);
        fill();
      },
    }),
    [fill, keepAwake],
  );
}

async function play(audio: AudioContext): Promise<void> {
  if (audio.state !== "running") await audio.resume();
  for (const note of NOTES) {
    const from = audio.currentTime + note.at;
    const tone = audio.createOscillator();
    const volume = audio.createGain();
    tone.frequency.value = note.hertz;
    volume.gain.setValueAtTime(LOUDNESS, from);
    volume.gain.exponentialRampToValueAtTime(0.001, from + NOTE_SECONDS);
    tone.connect(volume).connect(audio.destination);
    tone.start(from);
    tone.stop(from + NOTE_SECONDS);
  }
}

function ignore(): void {}
