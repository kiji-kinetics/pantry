export type CommerceCommandInput<Command> = Command extends unknown
  ? Omit<Command, CommerceServerCommandField> & {
      readonly [Field in CommerceServerCommandField]?: never;
    }
  : never;

type CommerceServerCommandField =
  "schemaVersion" | "organisationId" | "actionNonce" | "requestedAt";

const SERVER_COMMAND_FIELDS: readonly CommerceServerCommandField[] = [
  "schemaVersion",
  "organisationId",
  "actionNonce",
  "requestedAt",
];

export function commerceCommandInput<Command extends object>(
  command: Command,
): CommerceCommandInput<Command> {
  const input: Record<string, unknown> = { ...(command as object) };
  for (const field of SERVER_COMMAND_FIELDS) delete input[field];
  return input as CommerceCommandInput<Command>;
}
