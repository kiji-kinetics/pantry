import type { MenuBoardOnScreens } from "@kiji-kinetics/area-cafe-contract/server/menu-board-commands";
import { readCafeImageContents } from "@kiji-kinetics/area-cafe-contract/server/media";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { MenuBoardElement } from "@kiji-kinetics/menu-board-crdt/board";
import { menuBoardPageElements } from "@kiji-kinetics/menu-board-crdt/pages";
import { encodeBase64 } from "@kiji-kinetics/std";
import { readPublishedCafeMenu } from "./control/routes/menu-screens";
import { takeMenuBoardScreenshot } from "./menu-board-screenshot";

const SCREENSHOT_IMAGE_BYTES = 12 * 1024 * 1024;
const CHECKED_LANGUAGE_SETS = 3;
const LOOKS_AT_ONE_TIME = 3;
const CHECK_DEADLINE_MS = 45_000;

type MenuBoardCutText = Readonly<{
  elementIds: readonly string[];
  texts: number;
  pagesNotChecked: number;
}>;

type Look = Awaited<ReturnType<typeof takeMenuBoardScreenshot>>;

export async function menuBoardCutText(
  env: Env,
  organisationId: OrganisationId,
  { picture, menu, screenLanguages }: MenuBoardOnScreens,
): Promise<MenuBoardCutText | null> {
  const { title, layout, style, pages, elements } = picture;
  const published = await readPublishedCafeMenu(env, organisationId);
  const languageSets =
    screenLanguages.length === 0
      ? [[]]
      : screenLanguages.slice(0, CHECKED_LANGUAGE_SETS);
  const pageIds: readonly (string | undefined)[] =
    pages === undefined ? [undefined] : pages.map((page) => page.id);
  const pageImages = new Map<
    string | undefined,
    Promise<Readonly<Record<string, string>>>
  >();
  const imagesOf = (pageId: string | undefined) => {
    const known = pageImages.get(pageId);
    if (known !== undefined) return known;
    const read = screenshotImages(
      env,
      organisationId,
      menuBoardPageElements(pages, elements, pageId),
    );
    pageImages.set(pageId, read);
    return read;
  };
  const wanted = pageIds.flatMap((pageId) =>
    languageSets.map((languages) => ({ pageId, languages })),
  );
  const deadline = Date.now() + CHECK_DEADLINE_MS;
  const looks: Look[] = [];
  for (
    let start = 0;
    start < wanted.length && Date.now() < deadline;
    start += LOOKS_AT_ONE_TIME
  )
    looks.push(
      ...(await Promise.all(
        wanted
          .slice(start, start + LOOKS_AT_ONE_TIME)
          .map(async ({ pageId, languages }) =>
            takeMenuBoardScreenshot(env, {
              board: {
                title,
                layout,
                style,
                ...(pages === undefined ? {} : { pages }),
                elements,
              },
              ...(pageId === undefined ? {} : { pageId }),
              menu,
              facts: published?.facts ?? null,
              languages,
              images: await imagesOf(pageId),
            }),
          ),
      )),
    );
  const elementIds = new Set<string>();
  const pageTexts = new Map<string | undefined, number>();
  const notChecked = new Set<string | undefined>();
  let seen = 0;
  for (const [index, wish] of wanted.entries()) {
    const look = looks[index];
    if (look === undefined || !look.ok) {
      notChecked.add(wish.pageId);
      continue;
    }
    seen += 1;
    const cut = look.value.report.faults.filter(
      (fault) => fault.kind === "text_cut_off",
    );
    for (const fault of cut)
      if (fault.elementId !== "") elementIds.add(fault.elementId);
    pageTexts.set(
      wish.pageId,
      Math.max(
        pageTexts.get(wish.pageId) ?? 0,
        cut.reduce((sum, fault) => sum + fault.count, 0),
      ),
    );
  }
  if (seen === 0) return null;
  const texts = [...pageTexts.values()].reduce((sum, count) => sum + count, 0);
  return {
    elementIds: [...elementIds].sort(),
    texts,
    pagesNotChecked: notChecked.size,
  };
}

export async function screenshotImages(
  env: Env,
  organisationId: OrganisationId,
  elements: readonly MenuBoardElement[],
): Promise<Readonly<Record<string, string>>> {
  const mediaIds = new Set(
    elements.flatMap((element) =>
      element.kind === "image" ? [element.mediaId] : [],
    ),
  );
  if (mediaIds.size === 0) return {};
  const contents = await readCafeImageContents(
    env,
    organisationId,
    mediaIds,
    SCREENSHOT_IMAGE_BYTES,
  );
  return Object.fromEntries(
    [...contents].map(([mediaId, { bytes, contentType }]) => [
      mediaId,
      `data:${contentType};base64,${encodeBase64(bytes)}`,
    ]),
  );
}
