/**
 * Drag and drop of fields, on pointer events: the same code serves a mouse, a
 * pen and a finger (from the grip), which the browser's own drag and drop does
 * not.
 */

import React from 'react';
import { DRAG_THRESHOLD, dropIndex, scrollStep } from '../model/drag.js';

/** @typedef {{ kind: string } | { uid: string }} DragSource */
/** @typedef {{ source: DragSource, label: string, x: number, y: number, index: number | null }} DragState */

/** @param {Element | null} element */
function scrollParent(element) {
  for (let node = element?.parentElement; node; node = node.parentElement) {
    const { overflowY } = getComputedStyle(node);
    if ((overflowY === 'auto' || overflowY === 'scroll') && node.scrollHeight > node.clientHeight) return node;
  }
  return document.scrollingElement;
}

/**
 * @param {{ zoneRef: { current: HTMLElement | null }, onDrop: (source: DragSource, index: number) => void }} options
 *   `zoneRef`: the form area, whose fields carry `data-tfx-item`.
 */
export function useFieldDrag({ zoneRef, onDrop }) {
  const [drag, setDrag] = React.useState(/** @type {DragState | null} */ (null));
  const drop = React.useRef(onDrop);
  drop.current = onDrop;
  const stop = React.useRef(() => {});
  // A press which became a drag must not also count as a click on the palette.
  const dragged = React.useRef(false);

  React.useEffect(() => () => stop.current(), []);

  const start = React.useCallback(
    /** @param {import('react').PointerEvent} event @param {DragSource} source @param {string} label */
    (event, source, label) => {
      if (event.button !== 0 || event.isPrimary === false) return;
      stop.current();
      dragged.current = false;
      const { pointerId } = event;
      const origin = { x: event.clientX, y: event.clientY };
      let point = origin;
      let index = null;
      let timer;
      let scroller = null;

      const measure = () => {
        const zone = zoneRef.current;
        if (!zone) return;
        const items = [...zone.querySelectorAll('[data-tfx-item]')].map((item) => item.getBoundingClientRect());
        index = dropIndex(point, zone.getBoundingClientRect(), items);
        setDrag({ source, label, ...point, index });
      };
      const scroll = () => {
        if (!scroller) return;
        const view =
          scroller === document.scrollingElement
            ? { top: 0, bottom: window.innerHeight }
            : scroller.getBoundingClientRect();
        const step = scrollStep(point.y, view);
        if (step === 0) return;
        const before = scroller.scrollTop;
        scroller.scrollTop += step;
        if (scroller.scrollTop !== before) measure();
      };
      const onMove = (/** @type {PointerEvent} */ move) => {
        if (move.pointerId !== pointerId) return;
        point = { x: move.clientX, y: move.clientY };
        if (!dragged.current) {
          if (Math.hypot(point.x - origin.x, point.y - origin.y) < DRAG_THRESHOLD) return;
          dragged.current = true;
          document.body.style.userSelect = 'none';
          scroller = scrollParent(zoneRef.current);
          timer = setInterval(scroll, 16);
        }
        move.preventDefault();
        measure();
      };
      const onUp = (/** @type {PointerEvent} */ up) => {
        if (up.pointerId !== pointerId) return;
        const landed = dragged.current ? index : null;
        stop.current();
        if (landed !== null) drop.current(source, landed);
      };
      const onCancel = () => stop.current();
      const onKey = (/** @type {KeyboardEvent} */ key) => {
        if (key.key !== 'Escape' || !dragged.current) return;
        key.preventDefault();
        key.stopPropagation();
        stop.current();
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onCancel);
      window.addEventListener('blur', onCancel);
      window.addEventListener('keydown', onKey, true);
      stop.current = () => {
        stop.current = () => {};
        clearInterval(timer);
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onCancel);
        window.removeEventListener('blur', onCancel);
        window.removeEventListener('keydown', onKey, true);
        document.body.style.userSelect = '';
        setDrag(null);
      };
    },
    [zoneRef],
  );

  /**
   * Whether a click ends a drag. Every press starts afresh, and a click from the
   * keyboard or a screen reader (`detail` 0) comes without a press.
   */
  const endsDrag = React.useCallback((/** @type {{ detail: number }} */ click) => click.detail > 0 && dragged.current, []);

  return { drag, start, endsDrag };
}
