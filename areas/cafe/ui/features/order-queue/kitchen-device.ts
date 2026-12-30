import React from "react";
import { playChime } from "@kiji-kinetics/ui/chime";

type KitchenDevice = Readonly<{
  start: (screen: HTMLElement | null) => void;
  chime: () => void;
  touched: () => void;
}>;

export function useKitchenDevice(): KitchenDevice {
  const audio = React.useRef<AudioContext | null>(null);
  const lock = React.useRef<WakeLockSentinel | null>(null);
  const started = React.useRef(false);
  const waits = React.useRef<HTMLElement | null>(null);

  const fill = React.useCallback((): void => {
    const screen = waits.current;
    if (screen === null || document.fullscreenElement !== null) return;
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
      if (!started.current) void lock.current.release();
    } catch {}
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
        if (audio.current !== null) void playChime(audio.current).catch(ignore);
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

function ignore(): void {}
