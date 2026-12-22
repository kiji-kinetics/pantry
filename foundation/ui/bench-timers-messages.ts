import { defineMessages } from "@kiji-kinetics/std/language";

/** The words of the bench timers: the button of a step, and the strip. */
export const BENCH_TIMER_MESSAGES = defineMessages({
  en: {
    timers: "Timers",
    /** `of` is what the timer is for: "step 8". */
    start: (time: string, of: string) => `Start a ${time} timer for ${of}`,
    left: (clock: string, of: string) => `${clock} left for ${of}`,
    cancelOf: (of: string) => `Cancel the timer of ${of}`,
    done: "Time is up",
    stop: "Stop",
    stopOf: (of: string) => `Stop the timer of ${of}`,
    ended: (label: string) => `Time is up: ${label}.`,
  },
  ja: {
    timers: "タイマー",
    start: (time, of) => `${of}の${time}タイマーを開始`,
    left: (clock, of) => `${of}：残り${clock}`,
    cancelOf: (of) => `${of}のタイマーを取り消す`,
    done: "時間です",
    stop: "止める",
    stopOf: (of) => `${of}のタイマーを止める`,
    ended: (label) => `時間です：${label}`,
  },
});
