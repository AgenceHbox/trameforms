// Présentation facultative d'un widget : démonstration, vidéo, accessibilité déclarée et capture. Même
// affichage sur la fiche et avant l'import. Les adresses (https, contrôlées par le serveur) sont montrées en
// entier et jamais chargées ici : ce sont des liens à suivre. La capture est une image « data: ».

import type { WidgetPresentation } from "@/lib/widgets/library-exchange";
import { CARD_TEXTS } from "./library-texts";

export default function WidgetShowcase({ name, presentation }: { name: string; presentation: WidgetPresentation }) {
  const { demoUrl, videoUrl, screenshot, accessible } = presentation;
  const links = [
    { label: CARD_TEXTS.demo, url: demoUrl },
    { label: CARD_TEXTS.video, url: videoUrl },
  ].filter((link): link is { label: string; url: string } => link.url !== null);
  return (
    <>
      {(links.length > 0 || accessible) && (
        <dl className="tf-deflist">
          {links.map(({ label, url }) => (
            <div key={label} className="tf-widget-showcase-row">
              <dt>{label}</dt>
              <dd>
                <a href={url} target="_blank" rel="noopener noreferrer">
                  <bdi>{url}</bdi>
                  <span className="tf-sr-only"> {CARD_TEXTS.newTab}</span>
                </a>
              </dd>
            </div>
          ))}
          {accessible && (
            <div className="tf-widget-showcase-row">
              <dt>{CARD_TEXTS.accessibility}</dt>
              <dd>{CARD_TEXTS.accessible}</dd>
            </div>
          )}
        </dl>
      )}
      {screenshot && (
        // eslint-disable-next-line @next/next/no-img-element -- adresse « data: », rien à optimiser
        <img className="tf-widget-screenshot" src={screenshot} alt={CARD_TEXTS.screenshot(name)} />
      )}
    </>
  );
}
