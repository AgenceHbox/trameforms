// Dépôt des pièces jointes depuis la page publique, à la place du fournisseur « url » de Formio :
// chaque fichier part vers POST /api/uploads avec son propre défi ALTCHA (léger, résolu dans le
// navigateur pendant l'envoi). Aucune clé ni aucun secret ne transite par le navigateur.

type Component = Record<string, unknown> & { key?: string; type?: string; components?: unknown };

// Renseigne l'adresse de dépôt de chaque champ fichier (formulaire et clé du champ en paramètres).
// Copie du schéma : l'objet reçu du serveur n'est pas modifié.
export function withUploadUrls<T extends object>(schema: T, slug: string): T {
  const copy = structuredClone(schema);
  const walk = (list: unknown) => {
    if (!Array.isArray(list)) return;
    for (const component of list as Component[]) {
      if (!component || typeof component !== "object") continue;
      if (component.type === "file" && component.key) {
        component.storage = "url";
        component.url = `/api/uploads?form=${encodeURIComponent(slug)}&field=${encodeURIComponent(component.key)}`;
      }
      walk(component.components);
      // `rows` est un nombre de lignes sur un « Texte long ».
      for (const column of Array.isArray(component.columns) ? component.columns : []) walk(column?.components);
      for (const row of Array.isArray(component.rows) ? component.rows : []) {
        for (const cell of Array.isArray(row) ? row : []) walk(cell?.components);
      }
    }
  };
  walk((copy as { components?: unknown }).components);
  return copy;
}

async function uploadAltcha(): Promise<string> {
  const [{ solveChallenge, pbkdf2 }, response] = await Promise.all([
    import("altcha/lib"),
    fetch("/api/altcha?purpose=upload", { cache: "no-store" }),
  ]);
  if (!response.ok) throw "Vérification anti-robot indisponible, réessayez.";
  const challenge = await response.json();
  const solution = await solveChallenge({ challenge, deriveKey: pbkdf2.deriveKey });
  if (!solution) throw "Vérification anti-robot trop longue, réessayez.";
  return btoa(JSON.stringify({ challenge, solution }));
}

type ProgressCallback = (event: ProgressEvent) => void;
type AbortRegistration = (abort: () => void) => void;

function send(url: string, file: File, fileKey: string, altcha: string, onProgress?: ProgressCallback, onAbort?: AbortRegistration) {
  return new Promise<Record<string, unknown>>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const body = new FormData();
    body.append(fileKey, file);
    if (onProgress) xhr.upload.onprogress = onProgress;
    onAbort?.(() => xhr.abort());
    xhr.onload = () => {
      let result: Record<string, unknown> = {};
      try {
        result = JSON.parse(xhr.responseText);
      } catch {
        // Réponse non JSON (proxy) : message générique ci-dessous.
      }
      if (xhr.status >= 200 && xhr.status < 300 && typeof result.url === "string") resolve(result);
      else reject(typeof result.error === "string" ? result.error : `Envoi du fichier impossible (erreur ${xhr.status}).`);
    };
    xhr.onerror = () => reject("Connexion impossible. Vérifiez votre réseau puis réessayez.");
    // Formio reconnaît l'abandon à `type: "abort"`.
    xhr.onabort = () => reject({ type: "abort" });
    xhr.open("POST", url);
    xhr.setRequestHeader("X-Altcha", altcha);
    xhr.send(body);
  });
}

// Objet passé à Formio dans l'option `fileService` (même signature que Formio.uploadFile).
export function createUploadService(preview = false) {
  return {
    async uploadFile(
      _storage: string,
      file: File,
      fileName: string,
      _dir: string,
      onProgress?: ProgressCallback,
      url?: string,
      _options?: unknown,
      fileKey?: string,
      _groupPermissions?: unknown,
      _groupId?: unknown,
      onStart?: () => void,
      onAbort?: AbortRegistration,
    ) {
      if (preview) return { storage: "url", name: fileName, originalName: file.name, size: file.size, type: file.type };
      if (!url) throw "Ce champ n'accepte pas de fichier.";
      onStart?.();
      const altcha = await uploadAltcha();
      const result = await send(url, file, fileKey || "file", altcha, onProgress, onAbort);
      return { storage: "url", name: fileName, url: result.url, size: file.size, type: result.type ?? file.type, data: result };
    },
    // Retrait d'un fichier avant envoi : rien à faire côté serveur, la pièce jamais rattachée est purgée.
    async deleteFile() {
      return "File deleted";
    },
    async downloadFile(file: unknown) {
      return file;
    },
  };
}
