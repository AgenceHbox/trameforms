// Erreur stable de la console Trameforms : un code lisible par l'interface (traduit par la
// vue), jamais le texte brut d'un serveur. Module séparé de console-client.ts pour que la vue
// (src/console/ConsoleView.tsx) et ses tests n'aient pas à charger le SDK Twenty.

export class ConsoleError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
  ) {
    super(code);
    this.name = 'ConsoleError';
  }
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

// Code stable lu dans le corps de la réponse d'erreur (route de l'app ou API v1 relayée).
export function errorCodeOf(body: unknown, status: number): string {
  if (isObject(body)) {
    if (typeof body.code === 'string') return body.code;
    if (typeof body.error === 'string') return body.error;
  }
  return `http_${status}`;
}
