import React from 'react';
import { WIDGET_ICON_PATHS } from './widget-icons.js';

/** Line drawings on a 24 × 24 grid. */
const PATHS = {
  textfield: 'M4 7h16v10H4zM8 10v4',
  textarea: 'M4 5h16v14H4zM8 9h8M8 12h8M8 15h5',
  email: 'M3 6h18v12H3zM3 7l9 7 9-7',
  phoneNumber: 'M6 3h4l1.5 5L9 10a12 12 0 0 0 5 5l2-2.500 5 1.500v4a2 2 0 0 1-2 2A16 16 0 0 1 4 5a2 2 0 0 1 2-2z',
  number: 'M9 4 7 20M17 4l-2 16M4 9h16M4 15h16',
  currency: 'M9 4 7 20M17 4l-2 16M4 9h16M4 15h16',
  date: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
  time: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2',
  file: 'M12 16V5M8 9l4-4 4 4M4 15v5h16v-5',
  select: 'M4 7h16v10H4zM13 11l2 2 2-2',
  radio: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
  selectboxes: 'M4 5h5v5H4zM4 14h5v5H4zM13 7.500h7M13 16.500h7M5 7.500l1.200 1.200L9 6',
  checkbox: 'M4 4h16v16H4zM8 12l3 3 5-6',
  heading: 'M6 5v14M18 5v14M6 12h12',
  paragraph: 'M4 6h16M4 10h16M4 14h16M4 18h9',
  submit: 'M3 11 21 3l-7 18-3-7zM11 14 21 3',
  adresse: 'M12 21s7-6 7-11a7 7 0 1 0-14 0c0 5 7 11 7 11zM12 8a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
  geocomplete: 'M12 21s7-6 7-11a7 7 0 1 0-14 0c0 5 7 11 7 11zM12 8a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
  signatureDessin: 'M3 17c3-8 6-11 7-9s-4 8-2 8 4-5 5-4 0 3 2 3 3-1 6-1M3 21h18',
  listeClassable: 'M10 6h10M10 12h10M10 18h10M5 9V4M3.500 5.500 5 4l1.500 1.500M5 15v5M3.500 18.500 5 20l1.500-1.500',
  carte: 'M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14M15 6v14',
  etablissementScolaire: 'M2 9l10-5 10 5-10 5zM6 11v5c3 3 9 3 12 0v-5M22 9v6',
  url: 'M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1',
  lock: 'M6 11h12v9H6zM9 11V8a3 3 0 0 1 6 0v3',
  up: 'M12 19V5M6 11l6-6 6 6',
  down: 'M12 5v14M6 13l6 6 6-6',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5',
  undo: 'M9 7 4 12l5 5M4 12h10a5 5 0 0 1 5 5v1',
  redo: 'M15 7l5 5-5 5M20 12H10a5 5 0 0 0-5 5v1',
  back: 'M19 12H5M11 6l-6 6 6 6',
  plus: 'M12 5v14M5 12h14',
  close: 'M6 6l12 12M18 6 6 18',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  alert: 'M12 3 2 20h20zM12 10v4M12 17v.500',
  check: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM8 12l3 3 5-6',
  form: 'M5 3h14v18H5zM9 8h6M9 12h6M9 16h3',
};

/** @param {{ path: string, size?: number }} props */
function Drawing({ path, size = 16 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={path} />
    </svg>
  );
}

/** @param {{ name: string, size?: number }} props */
export const Icon = ({ name, size }) => <Drawing path={PATHS[name] ?? PATHS.form} size={size} />;

/**
 * Icon of a library widget. An unknown name, or no widget: the puzzle piece.
 * @param {{ widget?: { icon: string }, size?: number }} props
 */
export function WidgetIcon({ widget, size }) {
  const name = widget && Object.hasOwn(WIDGET_ICON_PATHS, widget.icon) ? widget.icon : 'puzzle';
  return <Drawing path={WIDGET_ICON_PATHS[name]} size={size} />;
}

/** Six dots: the usual mark of something that can be dragged. */
export function Grip() {
  return (
    <svg width="12" height="18" viewBox="0 0 12 18" fill="currentColor" aria-hidden="true">
      {[3, 9, 15].flatMap((y) => [3, 9].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.500" />))}
    </svg>
  );
}
