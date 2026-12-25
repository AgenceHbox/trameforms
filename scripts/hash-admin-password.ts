// Génère l'empreinte argon2id du mot de passe d'un compte administrateur, à coller dans
// ADMIN_PASSWORD_HASH (.env) avant `scripts/migrate-admin-account.ts` (ou pour tout changement de
// mot de passe). L'empreinte est auto-descriptive au format PHC ($argon2id$…) ; le mot de passe
// n'apparaît jamais en clair dans .env ni en base.
//
//   npx tsx scripts/hash-admin-password.ts 'mot-de-passe'

import { hashPassword } from "../src/lib/auth/session";

const password = process.argv[2];
if (!password) {
  console.error("Usage : npx tsx scripts/hash-admin-password.ts <mot-de-passe>");
  process.exit(1);
}
if (password.length < 12) {
  console.error("Refusé : 12 caractères minimum pour un mot de passe d'administration.");
  process.exit(1);
}

hashPassword(password)
  .then((hash) => console.log(hash))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
