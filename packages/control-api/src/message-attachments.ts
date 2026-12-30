export const MESSAGE_ATTACHMENT_POLICY = {
  revision: "plan37.m1.v1",
  maxFilesPerMessage: 10,
  maxFileBytes: 25 * 1024 * 1024,
  maxBatchBytes: 50 * 1024 * 1024,
  signatureHeaderBytes: 64,
  maxRedirects: 3,
  downloadTimeoutMs: 15_000,
} as const;
