// Ce qu'un widget demande, en clair : services contactés, adresse d'hébergement, accès et raisons. Même
// présentation sur la fiche, avant l'activation et avant l'import. Tout vient de l'auteur du widget :
// toujours du texte, jamais un lien ni du HTML.

import type { WidgetAccess } from "@/lib/widgets/library-exchange";
import { ACCESS_TEXTS } from "./library-texts";

export default function WidgetAccessList({ access }: { access: WidgetAccess }) {
  const { hostedUrl, hosts, permissions } = access;
  if (!hostedUrl && permissions.length === 0) return <p>{ACCESS_TEXTS.none}</p>;
  return (
    <div className="tf-widget-access">
      {hostedUrl && (
        <p>
          {ACCESS_TEXTS.hosted} <bdi className="tf-mono">{hostedUrl}</bdi>
        </p>
      )}
      {hosts.length > 0 && (
        <>
          <p>
            <strong>{ACCESS_TEXTS.hosts}</strong>
          </p>
          <ul>
            {hosts.map((host) => (
              <li key={host}>
                <bdi className="tf-mono">{host}</bdi>
              </li>
            ))}
          </ul>
          <p className="tf-muted">{ACCESS_TEXTS.hostsHelp}</p>
        </>
      )}
      {permissions.length > 0 && (
        <ul>
          {permissions.map(({ id, reason }, index) => (
            <li key={index}>
              {ACCESS_TEXTS.permission(id)}
              <br />
              <bdi className="tf-muted">{ACCESS_TEXTS.reason(reason)}</bdi>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
