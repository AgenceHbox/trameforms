/**
 * Geometry of the drag and drop: where a drop lands. No DOM here, so that the
 * rules are testable with plain rectangles.
 */

/** @typedef {{ left: number, right: number, top: number, bottom: number }} Box */

/** Distance the pointer travels before a press becomes a drag. */
export const DRAG_THRESHOLD = 5;
/** Margin around the form where a drop still counts. */
const REACH = 32;
/** Height of the band which scrolls the page while dragging. */
const EDGE = 56;

/**
 * Index the dragged field would be inserted before, or null outside the form.
 * @param {{ x: number, y: number }} point
 * @param {Box} zone - The form area.
 * @param {Box[]} items - Its fields, from top to bottom.
 * @returns {number | null}
 */
export function dropIndex({ x, y }, zone, items) {
  const inside =
    x >= zone.left - REACH && x <= zone.right + REACH && y >= zone.top - REACH && y <= zone.bottom + REACH;
  if (!inside) return null;
  const index = items.findIndex((item) => y < (item.top + item.bottom) / 2);
  return index === -1 ? items.length : index;
}

/**
 * Pixels to scroll at each step while the pointer is near an edge.
 * @param {number} y
 * @param {{ top: number, bottom: number }} view
 */
export function scrollStep(y, view) {
  if (y < view.top + EDGE) return -Math.ceil(Math.min(EDGE, view.top + EDGE - y) / 5);
  if (y > view.bottom - EDGE) return Math.ceil(Math.min(EDGE, y - (view.bottom - EDGE)) / 5);
  return 0;
}
