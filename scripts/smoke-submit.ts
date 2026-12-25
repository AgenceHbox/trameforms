// Soumission de bout en bout comme un navigateur : résout le défi ALTCHA puis envoie les données.
//
//   npx tsx scripts/smoke-submit.ts --base http://localhost:3100 --slug contact-exemple --data donnees.json
//
// À utiliser avec des données de test uniquement (patronyme ZZTEST*, e-mails @example.com).

import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { solveChallenge } from "altcha-lib";
import { deriveKey } from "altcha-lib/algorithms/pbkdf2";

const { values } = parseArgs({
  options: { base: { type: "string", default: "http://localhost:3100" }, slug: { type: "string" }, data: { type: "string" } },
});
if (!values.slug || !values.data) {
  console.error("Usage : --slug <formulaire> --data <fichier.json> [--base <url>]");
  process.exit(1);
}

async function main() {
  const challenge = await (await fetch(`${values.base}/api/altcha`)).json();
  const solution = await solveChallenge({ challenge, deriveKey });
  const altcha = Buffer.from(JSON.stringify({ challenge, solution })).toString("base64");
  const response = await fetch(`${values.base}/api/forms/${values.slug}/submissions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ data: JSON.parse(readFileSync(values.data!, "utf-8")), altcha }),
  });
  console.log(response.status, JSON.stringify(await response.json(), null, 1));
  process.exit(response.ok ? 0 : 1);
}

main();
