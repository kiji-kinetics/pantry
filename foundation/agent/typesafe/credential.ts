import type { TypeSafeAuthority } from "./authority";

export type ClassifierBackend = "typesafe" | "google_gemini" | "google_vertex";

export type TypeSafeCredential = Readonly<{
  provider: "typesafe";
  backend?: ClassifierBackend;
  apiKey: string;
  authority: TypeSafeAuthority;
}>;
