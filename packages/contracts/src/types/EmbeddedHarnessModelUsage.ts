export type EmbeddedHarnessModelUsage = {
  modelCalls: number;
  callsWithUsage: number;
  inputTokens: number;
  cachedInputTokens: number;
  outputTokens: number;
  reasoningTokens: number;
  totalTokens: number;
  /**
   * The context of the latest model call that reported usage, compaction
   * excepted. Usage from before the measure, and usage with no such call, has
   * none.
   */
  latestContext?: EmbeddedHarnessContextUsage;
};

/** How full one model call left the model's context window. */
export type EmbeddedHarnessContextUsage = {
  /** Every token of the call: its prompt and its answer. */
  tokens: number;
  /**
   * The part of `tokens` that the instructions and the tool definitions took.
   * An estimate from their length, at most `tokens`.
   */
  instructionTokens: number;
};
