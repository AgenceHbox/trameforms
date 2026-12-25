/** Words shown for a component: its name, its type, its display condition. */

import { t } from '../i18n.js';
import { kindOf, optionsOf, titleOf } from '../model/fields.js';
import { eachComponent, isRecord, readCondition, textOf } from '../model/schema.js';

/** Name of the type. An unknown type shows its technical name: Trameforms uses the same. */
export function typeLabel(component) {
  const kind = kindOf(component);
  return kind === null ? textOf(component?.type) || '?' : t(`fields.${kind}`);
}

export const nameOf = (component) => titleOf(component) || typeLabel(component);

/** @param {import('../model/schema.js').Component[]} components */
export const listNames = (components) => components.map(nameOf).join(', ');

/** Names of what a layout holds, without entering its content. */
export function containedNames(component, max = 5) {
  /** @type {string[]} */
  const names = [];
  eachComponent(component, (inner) => {
    if (inner !== component && typeof inner.key === 'string' && kindOf(inner) !== null) names.push(nameOf(inner));
  });
  const shown = names.slice(0, max).join(', ');
  return names.length > max ? `${shown} ${t('canvas.lockedMore', { count: String(names.length - max) })}` : shown;
}

/** Readable form of an expected answer: "yes" for a checkbox, the label for a choice. */
export function answerLabel(source, value) {
  if (!isRecord(source)) return value;
  if (kindOf(source) === 'checkbox') return t(value === 'true' ? 'page.yes' : 'page.no');
  return optionsOf(source)?.find((option) => String(option.value) === value)?.label || value;
}

/** Sentence describing when a component is shown, or '' when it always is. */
export function conditionLabel(component, findByKey) {
  const state = readCondition(component);
  if (state.kind !== 'simple') return '';
  const source = findByKey(state.condition.when);
  return t(state.condition.negate ? 'canvas.hiddenIf' : 'canvas.shownIf', {
    field: source ? nameOf(source) : state.condition.when,
    value: answerLabel(source, state.condition.eq),
  });
}
