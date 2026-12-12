/**
 * Plan 111 shipped the pointer anchor in two releases. A page of a bundle from
 * before the first release refuses a pointer frame with a third key, and a
 * room from before it refuses a `pointer_update` with an `anchor`. The first
 * release (12 December 2026) taught the page and the room to read the anchor.
 * The second release (13 December 2026) sets this to true, and the pages send
 * it. The room still sends an anchor only to a page that asked for it, so an
 * older page can share the room. The journeys of Plan 111 replace this file,
 * so that one page can be of each release.
 */
export const SHEET_POINTER_ANCHORS_SENT: boolean = true;
