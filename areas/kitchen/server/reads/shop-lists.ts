import { openMemberEntityPlane } from "@kiji-kinetics/area-commerce-contract/server/merchant-control";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { ReadContext } from "@kiji-kinetics/operations/read";
import { readerOf } from "@kiji-kinetics/operations/read-member";

type Opened = Awaited<ReturnType<typeof openMemberEntityPlane>>;

/**
 * The lists of the shop for the one who reads: purchase requests, production
 * requests. `published` says if the shop turned a list on. Not ok: the
 * Organisation has no merchant (`error`), or Commerce gave no answer.
 */
export async function openShopLists(
  context: Pick<ReadContext<Env>, "env" | "scope"> &
    Parameters<typeof readerOf>[0],
): Promise<
  | (Extract<Opened, { ok: true }>["value"] &
      Readonly<{ ok: true; published: (listId: string) => boolean }>)
  | Readonly<{
      ok: false;
      error: Extract<Opened, { ok: false }>["error"] | "unavailable";
    }>
> {
  const opened = await openMemberEntityPlane(context.env, readerOf(context));
  if (!opened.ok) return opened;
  const { merchantId, plane } = opened.value;
  const metadata = await plane.publishedResourceMetadata({
    kind: "enumerate",
    organisationId: context.scope.organisationId,
    merchantId,
  });
  if (!metadata.ok || metadata.value.kind !== "enumerated")
    return { ok: false, error: "unavailable" };
  const lists = new Set(
    metadata.value.lists.map(({ listId }) => String(listId)),
  );
  return {
    ...opened.value,
    ok: true,
    published: (listId) => lists.has(listId),
  };
}
