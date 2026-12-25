"use client";

import { useRouter } from "next/navigation";

// Sélecteur d'espace (ADR 0001 §12, saas) : liste les appartenances de l'utilisateur et navigue vers
// la racine `/admin/w/<slug>` de l'espace choisi. Ce n'est qu'un raccourci de navigation — l'URL
// porte l'espace et l'appartenance est re-vérifiée serveur à chaque requête, il n'autorise rien.
export default function WorkspaceSwitcher({
  current,
  memberships,
}: {
  current: string;
  memberships: { slug: string; name: string; role: string }[];
}) {
  const router = useRouter();
  return (
    <select
      className="tf-input"
      aria-label="Espace courant"
      value={current}
      onChange={(event) => {
        const slug = event.target.value;
        if (slug) router.push(`/admin/w/${slug}`);
      }}
    >
      {memberships.map((m) => (
        <option key={m.slug} value={m.slug}>
          {m.name} ({m.role})
        </option>
      ))}
    </select>
  );
}
