export type VoiceWorkerRequest =
  | Readonly<{ type: "audio_port"; port: MessagePort }>
  | Readonly<{ type: "listen" }>
  | Readonly<{ type: "hold_start" }>
  | Readonly<{ type: "hold_end" }>;

export type VoiceWorkerEvent =
  | Readonly<{ type: "ready" }>
  | Readonly<{ type: "failed" }>
  | Readonly<{ type: "wake" }>
  | Readonly<{ type: "near_wake" }>
  | Readonly<{ type: "no_speech" }>
  | Readonly<{ type: "captured"; pcm: Float32Array }>;
