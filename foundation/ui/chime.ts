/**
 * The sound of the Portal: two short notes, the second one higher. The
 * kitchen screen plays it for a new order, and a bench timer plays it at its
 * end. A browser plays a sound only after a touch, so the caller makes or
 * resumes its `AudioContext` in a tap.
 */
const NOTES = [
  { hertz: 660, at: 0 },
  { hertz: 880, at: 0.16 },
] as const;
const NOTE_SECONDS = 0.32;
const LOUDNESS = 0.5;

export async function playChime(audio: AudioContext): Promise<void> {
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
