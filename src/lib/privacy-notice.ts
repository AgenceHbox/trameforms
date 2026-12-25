// Information des répondants au moment de la collecte (ADR 0001 §13.1). Le contenu est celui du
// client (responsable du traitement) ; Trameforms fournit le support et le rend côté serveur.
//
// - Texte brut de 1 000 caractères au plus, jamais interprété comme HTML ;
// - lien `https:` uniquement (`http:` et `javascript:` refusés à l'enregistrement) ;
// - empreinte SHA-256 du triplet affiché, enregistrée sur chaque soumission (`privacyNoticeHash`).

import { createHash } from "node:crypto";

export const MAX_NOTICE_LENGTH = 1000;

export type PrivacyNotice = {
  controllerName: string | null;
  privacyNotice: string | null;
  privacyPolicyUrl: string | null;
};

export type NoticeValidation = { ok: true } | { ok: false; errors: string[] };

export function validatePrivacyNotice(notice: PrivacyNotice): NoticeValidation {
  const errors: string[] = [];
  if (notice.privacyNotice && notice.privacyNotice.length > MAX_NOTICE_LENGTH) {
    errors.push(`notice trop longue (${MAX_NOTICE_LENGTH} caractères maximum)`);
  }
  if (notice.privacyPolicyUrl) {
    let url: URL;
    try {
      url = new URL(notice.privacyPolicyUrl);
    } catch {
      return { ok: false, errors: ["lien vers la politique de confidentialité invalide"] };
    }
    if (url.protocol !== "https:") errors.push("lien refusé : https uniquement");
  }
  return errors.length ? { ok: false, errors } : { ok: true };
}

// Empreinte du triplet affiché, joints par un saut de ligne (ADR 0001 §13.1).
export function privacyNoticeHash(notice: PrivacyNotice): string {
  const text = [notice.controllerName ?? "", notice.privacyNotice ?? "", notice.privacyPolicyUrl ?? ""].join("\n");
  return createHash("sha256").update(text).digest("hex");
}

// Notice « complète » au sens du blocage de publication en saas (ADR 0001 §13.1) : responsable + au
// moins l'un des deux (texte ou lien).
export function isNoticeComplete(notice: PrivacyNotice): boolean {
  return Boolean(notice.controllerName && (notice.privacyNotice || notice.privacyPolicyUrl));
}
