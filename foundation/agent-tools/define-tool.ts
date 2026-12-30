import { Type, type Static, type TSchema } from "typebox";
import { Value } from "typebox/value";
import type { AuthorizedHarnessToolResult } from "@kiji-kinetics/contracts";
import type { CatalogExecutionContext } from "./catalog/execute";
import type {
  HarnessCapabilityName,
  HarnessToolDefinition,
} from "./catalog/types";
import { holdsTextLimits } from "@kiji-kinetics/contract-schema";
import { isRecord } from "@kiji-kinetics/std";
import type { Language } from "@kiji-kinetics/std/language";
import type { PreparedEffect } from "./tool-effect";

type ToolEffect =
  | "read"
  | "receipt"
  | "proposal"
  | "draft"
  | "scheduled"
  | "surface"
  | "operation";

type ToolRerun =
  | { readonly kind: "any_caller"; readonly reason: string }
  | { readonly kind: "script"; readonly reason: string }
  | { readonly kind: "none" };

type TurnToolFlag =
  | "memoryProposal"
  | "followUp"
  | "sideCaseProposal"
  | "chatKeep"
  | "permissionRequest";

type ToolSelection =
  | {
      readonly kind: "capability";
      readonly capability: HarnessCapabilityName;
    }
  | { readonly kind: "turn"; readonly flag: TurnToolFlag }
  | {
      readonly kind: "surface";
      readonly surface: string;
      readonly command: string;
    }
  | {
      readonly kind: "host";
      readonly host: string;
    };

export type ToolCall = {
  readonly callId: string;
  readonly execution: CatalogExecutionContext;
  readonly operationId: string;
};

type ToolHandler<Request> = (
  request: Request,
  call: ToolCall,
) => Promise<unknown>;

type ToolPrepare<Request> = (
  request: Request,
  call: ToolCall,
) => Promise<PreparedEffect>;

export type ToolResultEnvelope = {
  readonly success: (value: unknown) => Promise<AuthorizedHarnessToolResult>;
  readonly failure: (detail: string) => Promise<AuthorizedHarnessToolResult>;
};

type ToolSpec<Name extends string, Input extends TSchema, Request, Services> = {
  readonly name: Name;
  readonly description: string;
  readonly input: Input;
  readonly decode: (input: Static<Input>) => Request;
  readonly decodeOnly?: true;
  readonly effect: ToolEffect;
  readonly rerun: ToolRerun;
  readonly selection: ToolSelection;
  readonly directOnly?: true;
  readonly modelOnly?: true;
  readonly search?: Readonly<Record<Language, string>>;
  /**
   * Words of a person for the tool search. Unlike `search`, they do not keep
   * the tool out of the first request of a turn.
   */
  readonly words?: Readonly<Record<Language, string>>;
  readonly structuredOutput?: TSchema;
  readonly unavailable: string;
  readonly handler?: (
    services: Partial<Services>,
  ) => ToolHandler<Request> | undefined;
  readonly prepare?: (
    services: Partial<Services>,
  ) => ToolPrepare<Request> | undefined;
  readonly readReceipt?: (value: unknown) => string;
  readonly succeeded?: (value: unknown) => boolean;
  readonly outcomeUnknown?: (value: unknown) => boolean;
  readonly result?: ToolResultEnvelope;
  readonly unconfirmedFailure?: string;
  readonly guidance?: string;
  readonly parameters?: HarnessToolDefinition["parameters"];
  readonly strictFirst?: true | "before_type";
};

export type RegisteredTool<
  Name extends string = string,
  Family extends string = string,
  Services = never,
> = {
  readonly name: Name;
  readonly family: Family;
  readonly description: string;
  readonly input: TSchema;
  readonly effect: ToolEffect;
  readonly rerun: ToolRerun;
  readonly selection: ToolSelection;
  readonly directOnly: boolean;
  readonly modelOnly: boolean;
  readonly search?: Readonly<Record<Language, string>>;
  /**
   * Words of a person for the tool search. Unlike `search`, they do not keep
   * the tool out of the first request of a turn.
   */
  readonly words?: Readonly<Record<Language, string>>;
  readonly structuredOutput?: TSchema;
  readonly unavailable: string;
  readonly parse: (input: unknown) => unknown;
  readonly handler: (services: Services) => ToolHandler<unknown> | undefined;
  readonly prepare?: (services: Services) => ToolPrepare<unknown> | undefined;
  readonly readReceipt: (value: unknown) => string;
  readonly succeeded?: (value: unknown) => boolean;
  readonly outcomeUnknown?: (value: unknown) => boolean;
  readonly result?: ToolResultEnvelope;
  readonly unconfirmedFailure?: string;
  readonly guidance?: string;
  readonly parameters?: HarnessToolDefinition["parameters"];
  readonly strictFirst: boolean | "before_type";
};

export type AnyRegisteredTool = RegisteredTool<string, string, never>;

export function defineToolFamily<Services>() {
  return <const Family extends string>(family: Family) =>
    <const Name extends string, Input extends TSchema, Request>(
      spec: ToolSpec<Name, Input, Request, Services>,
    ): RegisteredTool<Name, Family, Services> => {
      if ((spec.handler === undefined) === (spec.prepare === undefined)) {
        throw new Error(
          `${spec.name} needs a handler or prepare, and not both`,
        );
      }
      if (
        (spec.effect === "draft" ||
          spec.effect === "receipt" ||
          spec.effect === "scheduled") &&
        spec.prepare === undefined
      ) {
        throw new Error(`${spec.name} has an effect, so it needs prepare`);
      }
      if (spec.effect === "surface" && spec.succeeded === undefined) {
        throw new Error(
          `${spec.name} is a surface tool with no outcome reader`,
        );
      }
      const parse = (input: unknown): Request => {
        if (spec.decodeOnly === true) {
          if (!holdsTextLimits(spec.input, input)) {
            throw new TypeError(`${spec.name} arguments are invalid`);
          }
          return spec.decode(input as Static<Input>);
        }
        if (!Value.Check(spec.input, input)) {
          throw new TypeError(`${spec.name} arguments are invalid`);
        }
        return spec.decode(input);
      };
      return {
        name: spec.name,
        family,
        description: spec.description,
        input: spec.input,
        effect: spec.effect,
        rerun: spec.rerun,
        selection: spec.selection,
        directOnly: spec.directOnly === true,
        modelOnly: spec.modelOnly === true,
        ...(spec.search === undefined ? {} : { search: spec.search }),
        ...(spec.words === undefined ? {} : { words: spec.words }),
        structuredOutput: spec.structuredOutput,
        unavailable: spec.unavailable,
        parse,
        handler: (spec.handler ?? noHandler) as RegisteredTool<
          Name,
          Family,
          Services
        >["handler"],
        ...(spec.prepare === undefined
          ? {}
          : {
              prepare: spec.prepare as NonNullable<
                RegisteredTool<Name, Family, Services>["prepare"]
              >,
            }),
        readReceipt: spec.readReceipt ?? readReceiptId,
        ...(spec.succeeded === undefined ? {} : { succeeded: spec.succeeded }),
        ...(spec.outcomeUnknown === undefined
          ? {}
          : { outcomeUnknown: spec.outcomeUnknown }),
        ...(spec.result === undefined ? {} : { result: spec.result }),
        ...(spec.unconfirmedFailure === undefined
          ? {}
          : { unconfirmedFailure: spec.unconfirmedFailure }),
        ...(spec.guidance === undefined ? {} : { guidance: spec.guidance }),
        ...(spec.parameters === undefined
          ? {}
          : { parameters: spec.parameters }),
        strictFirst: spec.strictFirst ?? false,
      };
    };
}

export function jsonSchema(schema: Readonly<Record<string, unknown>>) {
  return Type.Unsafe<unknown>(schema);
}

function noHandler(): undefined {
  return undefined;
}

function readReceiptId(value: unknown): string {
  if (
    value === null ||
    typeof value !== "object" ||
    typeof (value as { receiptId?: unknown }).receiptId !== "string"
  ) {
    throw new Error("Tool result has no receiptId");
  }
  return (value as { receiptId: string }).receiptId;
}

export function stringEnum<const Values extends readonly string[]>(
  values: Values,
) {
  return Type.Unsafe<Values[number]>({ type: "string", enum: values });
}

export function noArguments() {
  return Type.Object({}, { additionalProperties: false });
}

export function modelToolDefinition<Name extends string>(
  tool: RegisteredTool<Name, string, never>,
): HarnessToolDefinition & { readonly name: Name } {
  const parameters =
    tool.parameters ??
    (modelSchema(tool.input) as HarnessToolDefinition["parameters"]);
  const description =
    tool.guidance === undefined
      ? tool.description
      : `${tool.description} ${tool.guidance}`;
  if (tool.strictFirst === "before_type") {
    return {
      strict: true,
      type: "function",
      name: tool.name,
      description,
      parameters,
    };
  }
  return tool.strictFirst
    ? {
        type: "function",
        name: tool.name,
        strict: true,
        description,
        parameters,
      }
    : {
        type: "function",
        name: tool.name,
        description,
        strict: true,
        parameters,
      };
}

const LEADING_KEYS = ["type", "properties", "required"] as const;
const TRAILING_KEYS = ["additionalProperties"] as const;

function modelSchema(schema: unknown): unknown {
  if (Array.isArray(schema)) {
    return schema.map(modelSchema);
  }
  if (schema === null || typeof schema !== "object") {
    return schema;
  }
  const source = schema as Readonly<Record<string, unknown>>;
  const copy: Record<string, unknown> = {};
  for (const key of LEADING_KEYS) {
    if (key === "properties" && isRecord(source[key])) {
      copy[key] = Object.fromEntries(
        Object.entries(source[key]).map(([name, value]) => [
          name,
          modelSchema(value),
        ]),
      );
    } else if (key in source) {
      copy[key] = modelSchema(source[key]);
    } else if (key === "required" && source.type === "object") {
      copy[key] = [];
    }
  }
  for (const [key, value] of Object.entries(source)) {
    if (
      !(LEADING_KEYS as readonly string[]).includes(key) &&
      !(TRAILING_KEYS as readonly string[]).includes(key)
    ) {
      copy[key] = modelSchema(value);
    }
  }
  for (const key of TRAILING_KEYS) {
    if (key in source) {
      copy[key] = modelSchema(source[key]);
    }
  }
  return copy;
}
