// Pagination en boutons (G6) : la liste des numéros de page à afficher, avec ellipses. La cible
// cliquable doit faire au moins 24 px (porté par le CSS, jamais par ce calcul).

export type PageToken = number | "…";

// Suite de pages centrée sur la page courante, bornée à `maxVisible` boutons, toujours avec la
// première et la dernière page, et une ellipse quand un saut dépasse une page.
export function pageNumbers(current: number, total: number, maxVisible = 7): PageToken[] {
  if (total <= 1) return [1];
  const cur = Math.min(Math.max(1, current), total);

  if (total <= maxVisible) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }

  const tokens: PageToken[] = [1];
  const side = Math.floor((maxVisible - 3) / 2); // pages de part et d'autre de la courante, hors bornes
  let start = Math.max(2, cur - side);
  let end = Math.min(total - 1, cur + side);

  // Élargit la fenêtre quand la courante est près d'une borne, pour garder un nombre stable de boutons.
  if (cur - side <= 2) end = Math.min(total - 1, end + (side - (cur - 2)));
  if (cur + side >= total - 1) start = Math.max(2, start - (side - (total - 1 - cur)));

  if (start > 2) tokens.push("…");
  for (let p = start; p <= end; p++) tokens.push(p);
  if (end < total - 1) tokens.push("…");
  tokens.push(total);
  return tokens;
}
