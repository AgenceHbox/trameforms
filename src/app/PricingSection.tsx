// Section « Offres » de la landing. Rien n'y est annoncé avant d'être décidé : ni prix, ni limites, ni
// lieu d'hébergement, ni fonction absente du code (voir docs/saas-ouverture-etat.md, garde dans
// landing.test.ts). L'offre hébergée reste sans bouton tant que le mode saas est fermé.
type Offer = {
  name: string;
  tag: string | null;
  forWhom: string;
  note: string;
  cta: { label: string; href: string } | null;
  features: readonly string[];
};

const OFFERS: readonly Offer[] = [
  {
    name: "Chez vous",
    tag: null,
    forWhom: "Auto-hébergé, pour les équipes qui ont un serveur et quelqu’un pour s’en occuper.",
    note: "Sans abonnement · Licence AGPL-3.0",
    cta: { label: "Voir les outils reliés", href: "#outils" },
    features: ["Toutes les fonctions", "Formulaires et réponses sans limite", "Vos réponses sur votre serveur"],
  },
  {
    name: "Hébergé par H-Box",
    tag: "En préparation",
    forWhom: "Pour les équipes qui ne veulent pas gérer de serveur. Cette offre n’est pas encore ouverte.",
    note: "Les prix, les limites et le lieu d’hébergement seront indiqués ici avant l’ouverture.",
    cta: null,
    features: [],
  },
];

export default function PricingSection() {
  return (
    <section className="section container" id="offres" aria-labelledby="offres-titre" style={{ paddingTop: 0 }}>
      <div className="pricing-head">
        <p className="eyebrow">Offres</p>
        <h2 className="h2" id="offres-titre">
          Sur votre serveur dès maintenant. L’offre hébergée se prépare.
        </h2>
      </div>
      <div className="plans">
        {OFFERS.map((offer) => (
          <article key={offer.name} className="plan">
            {offer.tag ? <span className="plan__tag">{offer.tag}</span> : null}
            <h3>{offer.name}</h3>
            <p className="plan__for">{offer.forWhom}</p>
            <p className="plan__note">{offer.note}</p>
            {offer.cta ? (
              <a className="btn btn--secondary btn--block" href={offer.cta.href}>
                {offer.cta.label}
              </a>
            ) : null}
            {offer.features.length > 0 ? (
              <ul className="list-reset">
                {offer.features.map((feature) => (
                  <li key={feature}>
                    <svg className="icon icon--sm" aria-hidden="true">
                      <use href="#i-check" />
                    </svg>
                    {feature}
                  </li>
                ))}
              </ul>
            ) : null}
          </article>
        ))}
      </div>
    </section>
  );
}
