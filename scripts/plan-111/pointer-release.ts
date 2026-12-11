// The journeys' stand-in for `sheet-pointer-release.ts` of the multiplayer
// module (Plan 111): a page opened with `?sendAnchors` is a page of the
// second release, which sends the cell under its pointer. A page without it
// is a page of the first release, which only reads the cell.
export const SHEET_POINTER_ANCHORS_SENT: boolean = new URLSearchParams(
  window.location.search,
).has("sendAnchors");
