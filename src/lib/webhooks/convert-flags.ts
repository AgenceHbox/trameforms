// Analyse des arguments du script de conversion d'URL webhook (ADR 0001 §4).
//
// Extraite du script pour être testable (vitest n'inclut que `src/**/*.test.ts`). Deux formes
// équivalentes sont acceptées pour une option à valeur — `--form <slug>` (forme DOCUMENTÉE) et
// `--form=<slug>` — ainsi que les booléens `--reverse` et `--apply`, sans valeur.
//
// Tout drapeau inconnu, toute valeur manquante et tout argument positionnel sont refusés : un script
// de migration ne doit jamais deviner.

export interface ConvertFlags {
  form?: string;
  workspace?: string;
  reverse: boolean;
  apply: boolean;
}

export type ParseConvertFlagsResult = { ok: true; flags: ConvertFlags } | { ok: false; error: string };

const VALUE_FLAGS = new Set(["form", "workspace"]);
const BOOLEAN_FLAGS = new Set(["reverse", "apply"]);

export function parseConvertFlags(argv: readonly string[]): ParseConvertFlagsResult {
  const flags: ConvertFlags = { reverse: false, apply: false };

  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    if (!arg.startsWith("--")) return { ok: false, error: `argument inattendu : ${arg}` };

    const body = arg.slice(2);
    const eq = body.indexOf("=");
    const name = eq === -1 ? body : body.slice(0, eq);

    if (BOOLEAN_FLAGS.has(name)) {
      if (eq !== -1) return { ok: false, error: `le drapeau --${name} ne prend pas de valeur` };
      if (name === "reverse") flags.reverse = true;
      else flags.apply = true;
      continue;
    }

    if (!VALUE_FLAGS.has(name)) return { ok: false, error: `drapeau inconnu : --${name}` };

    let value: string | undefined;
    if (eq !== -1) {
      value = body.slice(eq + 1);
    } else {
      const next = argv[index + 1];
      // Une valeur ne peut pas être un autre drapeau : `--form --apply` est une erreur, pas un slug.
      if (next === undefined || next.startsWith("--")) return { ok: false, error: `valeur manquante pour --${name}` };
      value = next;
      index++;
    }

    if (value.length === 0) return { ok: false, error: `valeur vide pour --${name}` };
    if (name === "form") flags.form = value;
    else flags.workspace = value;
  }

  return { ok: true, flags };
}
