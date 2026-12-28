import type { CSSProperties } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { getMode } from "@/lib/mode";
import PricingSection from "./PricingSection";
import SiteHeader from "./SiteHeader";
// Feuille de la landing uniquement : aucun Bootstrap, aucun preflight Tailwind sur « / »
// (contrairement à admin.css et à la page publique /f, qui chargent les leurs).
import "./landing.css";

// Rendu à la demande : la cible des CTA de démarrage dépend du mode d'exécution
// (saas → inscription ; auto-hébergé → connexion, l'inscription y répond 404 par
// conception, ADR 0001 §3). Aucune logique métier touchée : simple choix de lien.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Trameforms — Rien ne se perd après l’envoi",
  description:
    "Des formulaires qui font le travail après l’envoi : vérifiés, transmis à vos outils, rejoués si besoin. À installer sur votre serveur.",
};

// Icônes inline : tracés reproduits sur la géométrie de Lucide (ISC, voir
// THIRD-PARTY-NOTICES.md) ; le logo Trameforms a été dessiné pour la maquette.
function IconSprite() {
  return (
    <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden="true">
      <symbol id="i-logo" viewBox="0 0 32 32">
        <circle cx="16" cy="16" r="15" fill="#6b2d5c" />
        <path d="M9 12.5h14M9 16.5h14M9 20.5h8" stroke="#ffd84d" strokeWidth="2.4" strokeLinecap="round" />
      </symbol>
      <symbol id="i-check" viewBox="0 0 24 24">
        <path d="M20 6 9 17l-5-5" />
      </symbol>
      <symbol id="i-menu" viewBox="0 0 24 24">
        <path d="M4 6h16M4 12h16M4 18h16" />
      </symbol>
      <symbol id="i-plus" viewBox="0 0 24 24">
        <path d="M12 5v14M5 12h14" />
      </symbol>
    </svg>
  );
}

export default function Home() {
  // Cible des CTA « Commencer / Créer / Essayer » selon le mode (voir plus haut).
  const startHref = getMode() === "saas" ? "/admin/signup" : "/admin/login";

  return (
    <div className="tf-landing">
      <IconSprite />
      <a className="skip-link" href="#contenu">
        Aller au contenu
      </a>

      <SiteHeader startHref={startHref} />

      <main id="contenu">
        <section className="hero container" aria-labelledby="hero-titre">
          <div className="hero__grid">
            <div>
              <p className="eyebrow">Formulaires, par H-Box</p>
              <h1 className="display" id="hero-titre">
                Rien ne se perd après <span className="mark">l’envoi</span>.
              </h1>
              <p className="lead">
                Trameforms vérifie chaque réponse, la transmet à vos outils et la renvoie si l’un d’eux ne
                répond pas. Installé chez vous, il garde vos réponses sur votre serveur.
              </p>
              <div className="cluster hero__cta">
                <Link className="btn btn--primary btn--lg" href={startHref}>
                  Créer mon premier formulaire
                </Link>
                {/* Pas de formulaire de démonstration public à ce jour : l’ancre mène au
                    récit du trajet d’une réponse (cible à trancher, voir rapport de lot). */}
                <a className="btn btn--secondary btn--lg" href="#trajet">
                  Remplir un exemple
                </a>
              </div>
              <p className="hero__note">Sans abonnement en auto-hébergement · Offre hébergée en préparation.</p>
            </div>

            <figure
              className="scene reveal"
              aria-label="Exemple : un formulaire de demande de séjour et le reçu de sa transmission"
            >
              <div className="paper" aria-hidden="true">
                <div className="paper__org">
                  <span>AL</span>
                  <span>Atelier Linguo · étape 1 sur 4</span>
                </div>
                <h2>Où votre enfant souhaite-t-il partir ?</h2>
                <div className="progress">
                  <div className="progress__bar" style={{ "--value": "25%" } as CSSProperties} />
                </div>
                <div className="fake">
                  <div className="on">
                    Malte <small>anglais · dès 1 290€</small>
                  </div>
                  <div>
                    Valence <small>espagnol · dès 1 150€</small>
                  </div>
                  <div>
                    Berlin <small>allemand · dès 1 240€</small>
                  </div>
                </div>
              </div>
              <div className="ticket">
                <h3>Réponse de Camille R. · 14:02</h3>
                <ol className="list-reset">
                  <li>
                    <svg className="icon icon--sm" aria-hidden="true">
                      <use href="#i-check" />
                    </svg>
                    Vérifiée
                    <time>14:02</time>
                  </li>
                  <li>
                    <svg className="icon icon--sm" aria-hidden="true">
                      <use href="#i-check" />
                    </svg>
                    Transmise à n8n
                    <time>14:02</time>
                  </li>
                  <li>
                    <svg className="icon icon--sm" aria-hidden="true">
                      <use href="#i-check" />
                    </svg>
                    Fiche créée dans Twenty
                    <time>14:02</time>
                  </li>
                </ol>
              </div>
            </figure>
          </div>
        </section>

        <section className="section container" id="trajet" aria-labelledby="trajet-titre" style={{ paddingTop: 0 }}>
          <div className="story-head">
            <p className="eyebrow">Le trajet d’une réponse</p>
            <h2 className="h2" id="trajet-titre">
              Un formulaire ne s’arrête pas au bouton <span className="mark">Envoyer</span>.
            </h2>
            <p>
              C’est là que commence le travail : vérifier, transmettre, recommencer si besoin, conserver ce
              qu’il faut et pas plus. Voici ce que Trameforms fait de chaque réponse.
            </p>
          </div>
          <ol className="story list-reset">
            <li className="chapter reveal">
              <span className="chapter__n" aria-hidden="true">
                1
              </span>
              <h3>Elle est vérifiée.</h3>
              <div>
                <p>
                  Les erreurs s’affichent au bon moment et disent quoi faire. L’anti-robot ALTCHA fonctionne
                  sans service tiers et ne dépose aucun traceur.
                </p>
                <span className="proof badge badge--success">Aucune réponse robotisée cette semaine</span>
              </div>
            </li>
            <li className="chapter reveal">
              <span className="chapter__n" aria-hidden="true">
                2
              </span>
              <h3>Elle est transmise.</h3>
              <div>
                <p>
                  Vers votre scénario n8n, avec une signature qui prouve son origine. Vers Twenty, où elle
                  crée ou complète une fiche. En PDF, dans l’e-mail de confirmation.
                </p>
                <span className="proof badge badge--primary">Transmise à n8n à 14:02</span>
              </div>
            </li>
            <li className="chapter reveal">
              <span className="chapter__n" aria-hidden="true">
                3
              </span>
              <h3>Elle repart si besoin.</h3>
              <div>
                <p>
                  Votre outil ne répond pas ? Trameforms réessaie huit fois, puis vous prévient. Un bouton
                  « Rejouer la transmission » attend sur la réponse.
                </p>
                <span className="proof badge badge--warning">Nouvelle tentative dans 4 min</span>
              </div>
            </li>
            <li className="chapter reveal">
              <span className="chapter__n" aria-hidden="true">
                4
              </span>
              <h3>Elle reste chez vous.</h3>
              <div>
                <p>
                  En auto-hébergement, la réponse est enregistrée sur votre serveur. Vous l’exportez ou l’effacez
                  quand vous le décidez.
                </p>
                <span className="proof badge badge--info">Enregistrée sur votre serveur</span>
              </div>
            </li>
          </ol>
        </section>

        <section className="container" aria-labelledby="keep-titre">
          <div className="keep inverse">
            <p className="eyebrow" style={{ color: "var(--highlight)" }}>
              Ce que vous gardez
            </p>
            <h2 className="h2" id="keep-titre" style={{ marginTop: "var(--space-4)" }}>
              La main sur vos réponses, et la preuve qu’elles sont bien arrivées.
            </h2>
            <div className="keep__grid">
              <div>
                <p className="keep__big">Chez vous</p>
                <p>Trameforms s’installe sur votre serveur, avec Docker.</p>
              </div>
              <div>
                <p className="keep__big">0 traceur</p>
                <p>Polices, scripts et anti-robot servis localement.</p>
              </div>
              <div>
                <p className="keep__big">AGPL-3.0</p>
                {/* C7 (rapport licences Phase 2a) : seule la mention « code sous licence
                    AGPL-3.0 » est autorisée tant que le dépôt est privé ; la phrase de la
                    maquette qui revendiquait l’ouverture du code est réécrite ici. */}
                <p>
                  Code sous licence AGPL-3.0 : vous pouvez l’utiliser et le modifier ; si vous le proposez
                  modifié en ligne, vous partagez vos modifications.
                </p>
              </div>
            </div>
          </div>
        </section>

        <section className="section container" id="outils" aria-labelledby="outils-titre">
          <div className="tools">
            <div>
              <p className="eyebrow">Vos outils</p>
              <h2 className="h2" id="outils-titre" style={{ marginTop: "var(--space-4)" }}>
                Branché sur ce que vous utilisez déjà.
              </h2>
            </div>
            <dl>
              <div>
                <dt>Automatisations</dt>
                <dd>
                  Webhooks signés HMAC-SHA256 : branchez n8n, Make, Zapier ou votre propre script. Chaque
                  scénario vérifie l’origine avant d’accepter la réponse.
                </dd>
              </div>
              <div>
                <dt>Votre CRM</dt>
                <dd>
                  Twenty nativement, tout autre CRM via webhook ou API. Chaque question alimente un champ de
                  personne ou d’entreprise. Pas de doublon.
                </dd>
              </div>
              <div>
                <dt>PDF</dt>
                <dd>Un récapitulatif à vos couleurs, joint à l’e-mail ou téléchargeable depuis la réponse.</dd>
              </div>
              <div>
                <dt>Import</dt>
                <dd>
                  Vous venez de Jotform ? Questions, pages et conditions arrivent dans un brouillon à relire.
                  Google Forms, Tally et Typeform : bientôt.
                </dd>
              </div>
            </dl>
          </div>
        </section>

        <PricingSection />

        <section className="section container" id="questions" aria-labelledby="faq-titre" style={{ paddingTop: 0 }}>
          <div className="faq">
            <div>
              <p className="eyebrow">Questions</p>
              <h2 className="h2" id="faq-titre" style={{ marginTop: "var(--space-4)", fontSize: "var(--fs-2xl)" }}>
                Ce qu’on nous demande le plus souvent.
              </h2>
            </div>
            <div>
              <details>
                <summary>
                  Et si mon CRM ne répond pas ?
                  <span className="plus" aria-hidden="true">
                    <svg className="icon icon--sm">
                      <use href="#i-plus" />
                    </svg>
                  </span>
                </summary>
                <p>
                  La réponse est conservée. Trameforms réessaie huit fois en espaçant les tentatives, puis
                  affiche une alerte dans la liste de vos formulaires. Vous la rejouez d’un clic quand votre outil revient.
                </p>
              </details>
              <details>
                <summary>
                  Où sont mes réponses ?
                  <span className="plus" aria-hidden="true">
                    <svg className="icon icon--sm">
                      <use href="#i-plus" />
                    </svg>
                  </span>
                </summary>
                <p>
                  En auto-hébergement, sur votre serveur. L’offre hébergée par H-Box est en préparation : son lieu
                  d’hébergement sera indiqué ici avant l’ouverture.
                </p>
              </details>
              <details>
                <summary>
                  Puis-je importer un formulaire que j’ai déjà ailleurs ?
                  <span className="plus" aria-hidden="true">
                    <svg className="icon icon--sm">
                      <use href="#i-plus" />
                    </svg>
                  </span>
                </summary>
                <p>
                  Depuis Jotform, oui : l’import reprend questions, pages et conditions dans un brouillon. Vous
                  relisez, puis vous publiez la version 1. Google Forms, Tally et Typeform arrivent bientôt.
                </p>
              </details>
              <details>
                <summary>
                  Que veut dire « AGPL-3.0 » pour moi ?
                  <span className="plus" aria-hidden="true">
                    <svg className="icon icon--sm">
                      <use href="#i-plus" />
                    </svg>
                  </span>
                </summary>
                <p>
                  Vous pouvez utiliser et modifier Trameforms librement. Si vous proposez une version modifiée à
                  d’autres en ligne, vous partagez vos modifications.
                </p>
              </details>
            </div>
          </div>
        </section>

        <section className="final container" aria-labelledby="final-titre">
          <h2 className="display" id="final-titre">
            Votre prochain formulaire mérite <span className="mark">mieux</span> qu’une boîte mail pleine.
          </h2>
          <div className="cluster">
            <Link className="btn btn--primary btn--lg" href={startHref}>
              Créer mon premier formulaire
            </Link>
            <Link className="btn btn--secondary btn--lg" href="/admin">
              Découvrir l’éditeur
            </Link>
          </div>
        </section>
      </main>

      <footer className="site-footer">
        <div className="container">
          <div className="footer-grid">
            <div>
              <Link className="brand" href="/">
                <svg aria-hidden="true">
                  <use href="#i-logo" />
                </svg>
                Trameforms
              </Link>
              <p className="footer-sign">Rien ne se perd après l’envoi.</p>
            </div>
            <nav aria-label="Produit">
              <h2>Produit</h2>
              <ul className="list-reset">
                <li>
                  <a href="#trajet">Le trajet d’une réponse</a>
                </li>
                <li>
                  <Link href="/admin">L’éditeur</Link>
                </li>
                <li>
                  {/* Même réserve que le CTA du héro : pas de formulaire de démonstration
                      public ; ancre vers le récit en attendant une cible décidée. */}
                  <a href="#trajet">Un exemple</a>
                </li>
              </ul>
            </nav>
            <nav aria-label="Aide">
              <h2>Aide</h2>
              <ul className="list-reset">
                <li>
                  <a href="#outils">Installer chez vous</a>
                </li>
                <li>
                  <a href="#outils">Brancher vos outils</a>
                </li>
                <li>
                  <a href="#questions">Questions</a>
                </li>
              </ul>
            </nav>
            <nav aria-label="Légal">
              <h2>Légal</h2>
              <ul className="list-reset">
                {/* Pages légales pas encore réalisées : ancres de la maquette conservées
                    (cible à trancher, voir rapport de lot), jamais de lien mort. */}
                <li>
                  <a href="#questions">Mentions légales</a>
                </li>
                <li>
                  <a href="#questions">Confidentialité</a>
                </li>
                <li>
                  <a href="#questions">Licence</a>
                </li>
              </ul>
            </nav>
          </div>
          <div className="footer-bottom">
            <span>© 2026 Trameforms, par H-Box.</span>
            <span>Conçu en France</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
