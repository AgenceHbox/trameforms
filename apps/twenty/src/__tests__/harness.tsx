import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { ReactElement } from 'react';

// Harnais de tests composant (jsdom) : rendu React réel, événements natifs dispatchés.
// Aucun SDK Twenty ici : la vue console reçoit son traducteur et son appel API en props.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** Traducteur d'essai : descripteur source + interpolation {param}. */
export const t = (descriptor: string, values: Record<string, string | number> = {}): string =>
  descriptor.replace(/\{(\w+)\}/g, (_, name) => String(values[name] ?? `{${name}}`));

export type Rendered = { container: HTMLElement; root: Root; unmount: () => void };

export function render(element: ReactElement): Rendered {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(element));
  return {
    container,
    root,
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

/** Laisse les promesses en cours (appels API factices) se résoudre et React re-rendre. */
export async function flush(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
  });
}

export function click(element: Element): void {
  act(() => {
    element.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  });
}

export function buttonByText(container: HTMLElement, text: string): HTMLButtonElement {
  const found = Array.from(container.querySelectorAll('button')).find((button) => button.textContent?.trim() === text);
  if (!found) throw new Error(`Button not found: « ${text} »`);
  return found as HTMLButtonElement;
}

export function tabByRole(container: HTMLElement, name: string): HTMLButtonElement {
  const found = Array.from(container.querySelectorAll('[role="tab"]')).find((tab) => tab.textContent?.trim() === name);
  if (!found) throw new Error(`Tab not found: « ${name} »`);
  return found as HTMLButtonElement;
}

/** Change la valeur d'un <select> contrôlé par React puis envoie l'événement change. */
export function changeSelect(select: HTMLSelectElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set;
  act(() => {
    setter?.call(select, value);
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
}

/** Saisie dans un <input> contrôlé par React (contourne le traqueur de valeur de React). */
export function typeInput(input: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  const proto = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  act(() => {
    setter?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
