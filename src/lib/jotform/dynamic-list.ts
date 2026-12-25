// Widget Jotform « Listes déroulantes dynamiques » : arbre décrit par indentation.
//
//   Demi-Pair
//     Australie
//     Irlande
//   Immersion
//     Je ne sais pas encore
//
// Le widget soumet le chemin choisi joint par "\r\n" (ex. "Demi-Pair\r\nAustralie"),
// format que le workflow n8n Exemple découpe ensuite. On aplatit l'arbre en une liste de
// feuilles dont la valeur est ce chemin exact : le payload reste identique.

export type DynamicOption = { label: string; value: string };

const SEPARATOR = "\r\n";

export function parseDynamicList(list: string): DynamicOption[] {
  const lines = list
    .split(/\r?\n/)
    .map((raw) => ({ depth: raw.length - raw.trimStart().length, text: raw.trim() }))
    // "." est un séparateur visuel du widget, "*" marque un groupe à sous-niveau.
    .filter((line) => line.text !== "" && line.text !== ".")
    .map((line) => ({ ...line, text: line.text.replace(/^\*/, "").trim() }));

  const options: DynamicOption[] = [];
  const stack: { depth: number; text: string }[] = [];

  lines.forEach((line, index) => {
    while (stack.length > 0 && stack[stack.length - 1].depth >= line.depth) stack.pop();
    stack.push(line);
    const next = lines[index + 1];
    const isLeaf = !next || next.depth <= line.depth;
    if (isLeaf) {
      const path = stack.map((node) => node.text);
      options.push({ label: path.join(" — "), value: path.join(SEPARATOR) });
    }
  });

  return options;
}
