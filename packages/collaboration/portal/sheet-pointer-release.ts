/**
 * Plan 111 ships the pointer anchor in two releases. A page of a bundle from
 * before the first release refuses a pointer frame with a third key, and a
 * room from before it refuses a `pointer_update` with an `anchor`. The first
 * release teaches the page and the room to read the anchor. The second
 * release, at least one day later, sets this to true, and the pages start to
 * send it.
 */
export const SHEET_POINTER_ANCHORS_SENT: boolean = false;
