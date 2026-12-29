import type { MenuBoardOnScreens } from "@kiji-kinetics/area-cafe-contract/server/menu-board-commands";
import { readCafeImageContents } from "@kiji-kinetics/area-cafe-contract/server/media";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { MenuBoardElement } from "@kiji-kinetics/menu-board-crdt/board";
import { encodeBase64 } from "@kiji-kinetics/std";
import { readPublishedCafeMenu } from "./control/routes/menu-screens";
import { takeMenuBoardScreenshot } from "./menu-board-screenshot";

/**
 * A look at the draft of a board with what the shop holds now (CAFE-01): the
 * library images that a screenshot carries, and the check of a draft before
 * an agent publishes it.
 */

/** The most bytes of library images that one screenshot carries. */
const SCREENSHOT_IMAGE_BYTES = 12 * 1024 * 1024;
/** The most sets of screen languages that one publication check draws. */
const CHECKED_LANGUAGE_SETS = 3;

/** The texts that a draft cuts off: their elements, and the number of texts. */
type MenuBoardCutText = Readonly<{
  elementIds: readonly string[];
  texts: number;
}>;

/**
 * The texts that a board's draft cuts off on the screens that play it, with
 * the live prices: the check before an agent publishes a board (CAFE-01). A
 * browser draws the draft one time for each set of languages of those
 * screens, at most three, or in the language of the menu when no screen
 * plays the board. Null when a browser gave no answer: nobody then knows.
 */
export async function menuBoardCutText(
  env: Env,
  organisationId: OrganisationId,
  { picture, menu, screenLanguages }: MenuBoardOnScreens,
): Promise<MenuBoardCutText | null> {
  const { title, layout, style, elements } = picture;
  const [published, images] = await Promise.all([
    readPublishedCafeMenu(env, organisationId),
    screenshotImages(env, organisationId, elements),
  ]);
  const languageSets =
    screenLanguages.length === 0
      ? [[]]
      : screenLanguages.slice(0, CHECKED_LANGUAGE_SETS);
  const looks = await Promise.all(
    languageSets.map((languages) =>
      takeMenuBoardScreenshot(env, {
        board: { title, layout, style, elements },
        menu,
        facts: published?.facts ?? null,
        languages,
        images,
      }),
    ),
  );
  const elementIds = new Set<string>();
  let texts = 0;
  for (const look of looks) {
    if (!look.ok) return null;
    const cut = look.value.report.faults.filter(
      (fault) => fault.kind === "text_cut_off",
    );
    for (const fault of cut)
      if (fault.elementId !== "") elementIds.add(fault.elementId);
    texts = Math.max(
      texts,
      cut.reduce((sum, fault) => sum + fault.count, 0),
    );
  }
  return { elementIds: [...elementIds].sort(), texts };
}

/**
 * The library images that a board places, as data addresses by media ID. The
 * report of the page names an image that is not here as missing.
 */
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
