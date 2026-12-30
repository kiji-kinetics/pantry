import { isRecord, parseJsonOrNull } from "@kiji-kinetics/std";

export function standardBase64(value: string): string {
  return value.replaceAll("-", "+").replaceAll("_", "/");
}

export function paddedStandardBase64(value: string): string {
  const standard = standardBase64(value);
  return standard.padEnd(Math.ceil(standard.length / 4) * 4, "=");
}

export function jwtClaims(token: string): Record<string, unknown> | null {
  const payload = token.split(".")[1];
  if (payload === undefined || payload.length === 0) return null;
  try {
    const claims = parseJsonOrNull(atob(paddedStandardBase64(payload)));
    return isRecord(claims) ? claims : null;
  } catch {
    return null;
  }
}
