import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Paquets indépendants (dépendances, lint et tests propres) : app Twenty.
    "apps/**",
  ]),
  // Verrou durable (ADR 0001 §6.1.1, test §11.11) : le client brut `db` n'est importé que par la
  // couche à tenant (`src/lib/tenant/`) et par les scripts d'opération (migrations, cron, preuves).
  // Aucune route ni aucun module métier ne doit toucher la db globale : l'espace passe par `tenantDb`.
  {
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "@/lib/db",
              message:
                "Le client brut `db` est réservé à src/lib/tenant/ (et aux scripts d'opération). " +
                "Les routes et modules métier passent par tenantDb(ctx, …) pour l'isolation d'espace.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["src/lib/tenant/**", "scripts/**"],
    rules: { "no-restricted-imports": "off" },
  },
]);

export default eslintConfig;
