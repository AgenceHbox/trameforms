// Helpers purs sur un schéma Formio : clés, texte brut ↔ HTML, conditions
// d'affichage simples, références entre champs.
//
// Port TypeScript du modèle de l'éditeur visuel du plugin Timon
// (apps/timon/src/model/schema.js, tâche ca047e80), réutilisé tel quel par la
// console Twenty. Règle de tout l'éditeur : un schéma n'est jamais reconstruit,
// seulement patché. Tout ce que ces helpers ne comprennent pas est laissé
// intact, par référence. Aucun code d'un schéma n'est exécuté ici.

export type Component = Record<string, any>;
export type Schema = { display?: string; components?: Component[] } & Record<string, any>;
export type Condition = { when: string; eq: string; negate: boolean };

/** Traducteur injecté : descripteur source (anglais) + valeurs → texte affiché. */
export type Translate = (descriptor: string, values?: Record<string, string | number>) => string;

export const isRecord = (value: unknown): value is Record<string, any> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Une propriété texte, ou '' quand elle manque ou n'est pas un texte. */
export const textOf = (value: unknown): string => (typeof value === 'string' ? value : '');

/**
 * Visite chaque composant d'un schéma, à toute profondeur (colonnes, tableaux,
 * onglets…) : un composant est un objet portant un `type`. Les paramètres d'un
 * widget de bibliothèque n'en contiennent pas, quels que soient leurs noms.
 */
export function eachComponent(node: unknown, visit: (component: Component) => void): void {
  if (Array.isArray(node)) {
    for (const item of node) eachComponent(item, visit);
    return;
  }
  if (!isRecord(node)) return;
  if (typeof node.type === 'string') visit(node);
  for (const [name, value] of Object.entries(node)) {
    if (typeof value === 'object' && name !== 'widgetSettings') eachComponent(value, visit);
  }
}

/** Toutes les clés utilisées dans le schéma. */
export function schemaKeys(schema: unknown): Set<string> {
  const keys = new Set<string>();
  eachComponent(schema, (component) => {
    if (typeof component.key === 'string') keys.add(component.key);
  });
  return keys;
}

/** "Date d’arrivée" → "dateDArrivee" : la convention de l'éditeur Trameforms. */
export function camelKey(text: string, fallback = 'field'): string {
  const words = text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean);
  const key = words
    .map((word, i) => (i === 0 ? word.toLowerCase() : word[0].toUpperCase() + word.slice(1).toLowerCase()))
    .join('')
    .slice(0, 60);
  if (key === '') return fallback;
  return /^[0-9]/.test(key) ? `n${key}` : key;
}

export function uniqueKey(base: string, taken: { has(key: string): boolean }): string {
  if (!taken.has(base)) return base;
  let n = 2;
  while (taken.has(`${base}${n}`)) n += 1;
  return `${base}${n}`;
}

// --- Texte brut ↔ HTML (titres et paragraphes) ---

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const ENTITIES: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&nbsp;': ' ' };
const decodeHtml = (html: string) => html.replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (entity) => ENTITIES[entity]);

export const headingHtml = escapeHtml;

/** Texte d'un titre, ou null quand il porte une mise en forme que cet éditeur ne sait pas modifier. */
export function headingText(html: unknown): string | null {
  if (typeof html !== 'string') return html === undefined ? '' : null;
  if (!/[<>]|&#?\w+;/.test(html)) return html;
  const text = decodeHtml(html);
  return headingHtml(text) === html ? text : null;
}

/** Les lignes vides séparent les paragraphes, un saut de ligne simple reste un saut de ligne. */
export function paragraphHtml(text: string): string {
  if (text === '') return '';
  return text
    .split('\n\n')
    .map((block) => `<p>${escapeHtml(block).replace(/\n/g, '<br>')}</p>`)
    .join('');
}

/** Texte d'un paragraphe, ou null quand il porte une mise en forme non modifiable ici. */
export function paragraphText(html: unknown): string | null {
  if (typeof html !== 'string') return html === undefined ? '' : null;
  if (!/[<>]|&#?\w+;/.test(html)) return html;
  const text = decodeHtml(html.replace(/<\/p><p>/g, '\n\n').replace(/^<p>|<\/p>$/g, '').replace(/<br>/g, '\n'));
  return paragraphHtml(text) === html ? text : null;
}

/** Extrait lisible d'un contenu riche. Jamais affiché comme HTML, seulement comme texte. */
export function excerpt(html: unknown, max = 160): string {
  const spaced = textOf(html).replace(/<\/?(?:p|div|br|h[1-6]|[uo]l|li|t[rdh])\b[^>]*>/gi, ' ');
  const text = decodeHtml(spaced.replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

// --- Conditions d'affichage ---

/** Propriétés que Formio exécute comme du code : jamais écrites ici, seulement détectées. */
const CODE_KEYS = [
  'customConditional', 'calculateValue', 'customDefaultValue', 'custom', 'json', 'logic', 'fetch',
  'customAction', 'conditionalAddButton', 'onChange', 'onClick', 'function', 'isValidCheck',
];

const isBlank = (value: unknown): boolean =>
  value === undefined || value === null || value === false || value === '' ||
  (typeof value === 'string' && value.trim() === '') ||
  (typeof value === 'object' && Object.keys(value as object).length === 0);

/**
 * La condition d'affichage d'un composant :
 * - `none` : toujours affiché ;
 * - `simple` : un champ comparé à une valeur, que cet éditeur modifie ;
 * - `advanced` : tout le reste (code, plusieurs règles, autres opérateurs) : conservé tel quel.
 */
export function readCondition(component: Component): { kind: 'none' } | { kind: 'simple'; condition: Condition } | { kind: 'advanced' } {
  if (!isBlank(component.customConditional)) return { kind: 'advanced' };
  const conditional = component.conditional;
  if (isBlank(conditional)) return { kind: 'none' };
  if (!isRecord(conditional) || !isBlank(conditional.json)) return { kind: 'advanced' };

  const rules = conditional.conditions;
  if (!isBlank(rules)) {
    if (!Array.isArray(rules) || rules.length !== 1 || !isBlank(conditional.when) || isBlank(conditional.conjunction)) return { kind: 'advanced' };
    const [rule] = rules;
    const operator = isRecord(rule) ? rule.operator : null;
    if (!isRecord(rule) || typeof rule.component !== 'string' || (operator !== 'isEqual' && operator !== 'isNotEqual')) {
      return { kind: 'advanced' };
    }
    if (typeof rule.value === 'object' && rule.value !== null) return { kind: 'advanced' };
    const shown = conditional.show !== false && conditional.show !== 'false';
    return {
      kind: 'simple',
      condition: { when: rule.component, eq: String(rule.value ?? ''), negate: (operator === 'isNotEqual') === shown },
    };
  }

  if (isBlank(conditional.when)) return { kind: 'none' };
  if (typeof conditional.when !== 'string' || (typeof conditional.eq === 'object' && conditional.eq !== null)) {
    return { kind: 'advanced' };
  }
  return {
    kind: 'simple',
    condition: { when: conditional.when, eq: String(conditional.eq ?? ''), negate: String(conditional.show) !== 'true' },
  };
}

/**
 * Écrit une condition simple (null : toujours affiché). La notation déjà
 * présente dans le composant est conservée : l'éditeur Trameforms écrit
 * `conditions`, l'API documente `when`/`eq`.
 *
 * Garde-fou « aucune perte » : une condition ADVANCED (code, plusieurs
 * règles…) n'est jamais touchée — l'appel renvoie le composant intact. Seule
 * une condition simple (ou absente) peut être réécrite depuis ici.
 */
export function writeCondition(component: Component, condition: Condition | null): Component {
  if (readCondition(component).kind === 'advanced') return component;
  const previous = isRecord(component.conditional) ? component.conditional : {};
  if (condition === null) {
    const { show, when, eq, conjunction, conditions, ...others } = previous;
    const { conditional, ...rest } = component;
    return isBlank(others) || Object.values(others).every(isBlank) ? rest : { ...component, conditional: others };
  }
  const { when, eq, negate } = condition;
  if (Array.isArray(previous.conditions) && previous.conditions.length === 1) {
    return {
      ...component,
      conditional: {
        ...previous,
        show: true,
        conjunction: previous.conjunction ?? 'all',
        conditions: [
          { ...previous.conditions[0], component: when, operator: negate ? 'isNotEqual' : 'isEqual', value: eq },
        ],
      },
    };
  }
  const { conjunction, conditions, ...others } = previous;
  return { ...component, conditional: { ...others, show: !negate, when, eq } };
}

/**
 * Même résultat que le serveur pour une condition simple (règle Formio
 * legacy) : utilisé par les contrôles, qui n'exécutent jamais le code du schéma.
 */
export function conditionMet({ when, eq, negate }: Condition, values: Record<string, any>): boolean {
  const value = values[when];
  let equal: boolean;
  if (isRecord(value)) equal = value[eq] === true;
  else if (Array.isArray(value)) equal = value.map(String).includes(eq);
  else equal = String(value ?? '') === eq;
  return equal !== negate;
}

/**
 * Réponses d'un formulaire que personne n'a touché, comme sur la page publique :
 * les valeurs par défaut, et `false` pour une case décochée.
 */
export function initialValues(schema: Schema): Record<string, any> {
  const values: Record<string, any> = {};
  eachComponent(schema, ({ type, key, defaultValue }) => {
    if (typeof key !== 'string') return;
    if (defaultValue !== undefined && defaultValue !== null) values[key] = defaultValue;
    else if (type === 'checkbox') values[key] = false;
  });
  return values;
}

/** Vrai si un composant porte des réglages que seul Trameforms sait modifier (code, logique, plusieurs règles). */
export function hasAdvancedSettings(component: Component): boolean {
  if (readCondition(component).kind === 'advanced') return true;
  const own = ['calculateValue', 'customDefaultValue', 'logic', 'fetch', 'customAction', 'conditionalAddButton'];
  if (own.some((key) => !isBlank(component[key]))) return true;
  const validate = isRecord(component.validate) ? component.validate : {};
  return !isBlank(validate.custom) || !isBlank(validate.json);
}

/** Vrai si un texte JSON mentionne `name` comme mot entier. */
const mentions = (json: string, name: string): boolean =>
  new RegExp(`(^|[^\\w$])${JSON.stringify(name).slice(1, -1).replace(/[^\w]/g, '\\$&')}($|[^\\w$])`).test(json);

/**
 * Composants dont l'affichage ou la logique dépend de `key`, ou seulement de
 * sa réponse `value` quand elle est donnée.
 * - `simple` : une condition simple d'un champ de premier niveau, supprimable ;
 * - `locked` : tout le reste, à ne pas casser depuis ici.
 */
export function dependents(
  schema: Schema,
  key: string,
  editable: Set<Component>,
  value?: string,
): { simple: Component[]; locked: Component[] } {
  const found: { simple: Component[]; locked: Component[] } = { simple: [], locked: [] };
  eachComponent(schema, (component) => {
    if (component.key === key) return;
    const state = readCondition(component);
    const direct = state.kind === 'simple' && state.condition.when === key;
    // Autres références : code, plusieurs règles, ou un chemin (`container.key`).
    const holders = [component, component.validate, ...(direct ? [] : [component.conditional])].filter(isRecord);
    const locked = holders.some((holder) => {
      const texts = [...CODE_KEYS, 'conditions', 'when', 'eq'].filter((name) => !isBlank(holder[name])).map((name) => JSON.stringify(holder[name]));
      return texts.some((text) => mentions(text, key)) && (value === undefined || texts.some((text) => mentions(text, value)));
    });
    const simple = direct && (value === undefined || state.kind === 'simple' && state.condition.eq === value);
    if (locked || (simple && !editable.has(component))) found.locked.push(component);
    else if (simple) found.simple.push(component);
  });
  return found;
}
