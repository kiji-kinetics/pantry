export function matchPath(
  pathname: string,
  pattern: RegExp,
): readonly [string, string, string, string] | null {
  const result = pattern.exec(pathname);
  if (result === null) return null;
  return [result[1] ?? "", result[2] ?? "", result[3] ?? "", result[4] ?? ""];
}

export function decodeSegment(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return "";
  }
}

export function pathCaptures(
  pathname: string,
  pattern: RegExp,
): readonly string[] | null {
  const result = pattern.exec(pathname);
  return result === null ? null : result.slice(1);
}

export function decodeCapture(value: string | undefined): string {
  if (value === undefined) throw new Error("Control route capture is missing");
  return decodeURIComponent(value);
}

export function organisationPath(
  pathname: string,
  suffix: string,
): string | null {
  const escaped = suffix.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
  const captures = pathCaptures(
    pathname,
    new RegExp(`^/v1/control/organisations/([^/]+)/${escaped}$`, "u"),
  );
  return captures === null ? null : decodeCapture(captures[0]);
}

export function organisationPathPair(
  pathname: string,
  pattern: RegExp,
): Readonly<{ organisationIdRaw: string; valueRaw: string }> | null {
  const result = pattern.exec(pathname);
  return result?.[1] === undefined || result[2] === undefined
    ? null
    : {
        organisationIdRaw: decodeURIComponent(result[1]),
        valueRaw: decodeURIComponent(result[2]),
      };
}
