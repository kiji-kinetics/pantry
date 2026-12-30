export function hostTool(host: string) {
  return {
    decodeOnly: true,
    decode: (input: unknown): string => String(input),
    selection: { kind: "host", host },
    unavailable: `This tool needs the ${host} host`,
  } as const;
}

export const CAPABILITY_FREE_RERUN = { kind: "none" } as const;
