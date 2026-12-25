// Types partagés entre la console (front-component) et ses onglets.

import type { LibraryWidget } from 'src/lib/form-editor/library';

/** Ce que l'instance propose : types de champs (modules extra compris) et widgets de sa bibliothèque. */
export type WidgetOffer = { types: string[]; library: LibraryWidget[] };

export type DraftInfo = { id: string; version: number; schema: unknown };

export type FormDetail = {
  slug: string;
  title: string;
  status: string;
  publicPath: string | null;
  draft: DraftInfo | null;
  published: { version: number; schema: unknown } | null;
};
