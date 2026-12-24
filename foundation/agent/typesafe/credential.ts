import type { TypeSafeAuthority } from "./authority";

/**
 * Classifier backend executing the call: TypeSafe Jev (default), Google
 * Gemini Developer API (`gemini-decision-2`), or Google Vertex AI
 * (`gemini-decision-2`).
 */
export type ClassifierBackend = "typesafe" | "google_gemini" | "google_vertex";

export type TypeSafeCredential = Readonly<{
  provider: "typesafe";
  backend?: ClassifierBackend;
  apiKey: string;
  authority: TypeSafeAuthority;
}>;
