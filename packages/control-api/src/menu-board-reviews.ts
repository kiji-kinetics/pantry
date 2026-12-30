import { Type, type Static } from "typebox";
import {
  recordParser,
  NonNegativeInteger,
  PositiveInteger,
  textLimit,
} from "@kiji-kinetics/contract-schema";

const boardId = Type.String({ pattern: "^[A-Za-z0-9_:-]{1,128}$" });

const menuBoardCommentSchema = Type.Object({
  commentId: boardId,
  body: textLimit(Type.String({ minLength: 1, maxLength: 1000 })),
  author: Type.Object({
    kind: Type.Union([Type.Literal("person"), Type.Literal("agent")]),
    name: textLimit(Type.String({ maxLength: 256 })),
  }),
  mine: Type.Boolean(),
  createdAt: NonNegativeInteger,
});

const menuBoardCommentThreadSchema = Type.Object({
  threadId: boardId,
  elementId: boardId,
  onBoard: Type.Boolean(),
  resolvedAt: Type.Union([NonNegativeInteger, Type.Null()]),
  resolvedBy: Type.Union([
    textLimit(Type.String({ maxLength: 256 })),
    Type.Null(),
  ]),
  comments: Type.Array(menuBoardCommentSchema, { minItems: 1, maxItems: 300 }),
});

const menuBoardCommentListSchema = Type.Object({
  threads: Type.Array(menuBoardCommentThreadSchema, { maxItems: 300 }),
});

export type MenuBoardCommentThread = Static<
  typeof menuBoardCommentThreadSchema
>;

const decodeCommentList = recordParser(menuBoardCommentListSchema);

export function parseMenuBoardCommentThreads(
  raw: unknown,
): readonly MenuBoardCommentThread[] | null {
  const decoded = decodeCommentList({ threads: raw });
  return decoded.ok ? decoded.value.threads : null;
}

const menuBoardVersionSchema = Type.Object({
  versionId: Type.String({ pattern: "^[A-Za-z0-9_:-]{1,128}$" }),
  kind: Type.Union([
    Type.Literal("created"),
    Type.Literal("named"),
    Type.Literal("published"),
    Type.Literal("before_restore"),
    Type.Literal("auto"),
  ]),
  label: textLimit(Type.String({ maxLength: 80 })),
  documentRevision: PositiveInteger,
  createdBy: Type.Union([
    textLimit(Type.String({ maxLength: 256 })),
    Type.Null(),
  ]),
  createdAt: NonNegativeInteger,
});

export type MenuBoardVersionSummary = Static<typeof menuBoardVersionSchema>;

const decodeVersionList = recordParser(
  Type.Object({
    versions: Type.Array(menuBoardVersionSchema, { maxItems: 40 }),
  }),
);

export function parseMenuBoardVersions(
  raw: unknown,
): readonly MenuBoardVersionSummary[] | null {
  const decoded = decodeVersionList({ versions: raw });
  return decoded.ok ? decoded.value.versions : null;
}
