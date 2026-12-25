// Point de démarrage serveur (Next.js 16, `instrumentation.ts`). `register()` est appelé une seule
// fois à l'initialisation du serveur, avant qu'il ne traite la moindre requête. On y valide le mode
// d'exécution (`self-hosted` par défaut / `saas` refusé tant que l'isolation n'est pas complète) : une
// configuration saas invalide ou incomplète fait échouer le démarrage, jamais de repli silencieux
// (ADR 0001 §3).
//
// Aucune route ne lit `TRAMEFORMS_MODE` elle-même : `getMode()` (mémoïsé) expose le mode validé.

import { validateStartup } from "@/lib/mode";
import { runSaasUploadsStartupCheck } from "@/lib/tenant/startup";

export async function register(): Promise<void> {
  const mode = validateStartup(process.env);
  if (mode === "saas") {
    // Préalables de fichiers (ADR 0001 §6.2.2) : aucune pièce FLAT, hôte de FORMS_PUBLIC_URL vérifié.
    // Atteint seulement une fois `SAAS_AVAILABLE` activé (validateStartup lève d'abord sinon).
    await runSaasUploadsStartupCheck(process.env);
  }
}
