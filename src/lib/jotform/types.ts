// Formats bruts renvoyés par l'API Jotform (GET /form/{id}/questions et /properties).
// Tous les attributs sont des chaînes : Jotform ne type rien.

export type JotformQuestion = {
  qid: string;
  type: string;
  name: string;
  order: string;
  text?: string;
  required?: string;
  options?: string;
  sublabels?: string;
  validation?: string;
  cfname?: string;
  list?: string;
  default?: string;
  scaleAmount?: string;
  scaleFrom?: string;
  fromText?: string;
  toText?: string;
  mrows?: string;
  mcolumns?: string;
  allowMultiple?: string;
  extensions?: string;
  maxFileSize?: string;
  [key: string]: string | undefined;
};

export type JotformQuestions = Record<string, JotformQuestion>;

export type JotformTerm = {
  field: string;
  operator: string;
  value: string;
};

export type JotformAction = {
  visibility?: "Show" | "Hide" | string;
  field?: string;
  // Plusieurs champs pour « HideMultiple » / « ShowMultiple ».
  fields?: string[] | string;
  skipHide?: string;
  skipTo?: string;
  resultField?: string;
  equation?: string;
};

export type JotformCondition = {
  type: "field" | "page" | "calculation" | string;
  link: "Any" | "All" | string;
  // L'API renvoie terms/action tantôt en tableau, tantôt en JSON sérialisé.
  terms: JotformTerm[] | string;
  action: JotformAction[] | string;
};

export type JotformProperties = {
  title?: string;
  thankurl?: string;
  conditions?: JotformCondition[];
  [key: string]: unknown;
};
