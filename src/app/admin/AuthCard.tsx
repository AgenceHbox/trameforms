import { BrandMark } from "./AdminNav";

// Carte des pages hors coque (connexion, inscription, invitation, compte, choix d'espace), piste C
// « Gazette » : marque Trameforms en tête, un seul h1, carte posée sur le fond écru. Purement
// visuelle : chaque page garde ses gardes (getUser, signupPageState…) et ses formulaires.
export default function AuthCard({
  title,
  sub,
  width,
  children,
}: {
  title: string;
  sub?: React.ReactNode;
  /** « wide » : formulaires à plusieurs champs ; « xwide » : page de compte. */
  width?: "wide" | "xwide";
  children: React.ReactNode;
}) {
  const widthClass = width === "wide" ? " tf-login-card-wide" : width === "xwide" ? " tf-login-card-xwide" : "";
  return (
    <main className="tf-login">
      <div className={`tf-login-card${widthClass}`}>
        <p className="tf-auth-brand">
          <BrandMark />
          <span>Trameforms</span>
        </p>
        <h1>{title}</h1>
        {sub ? <p className="tf-login-sub">{sub}</p> : null}
        {children}
      </div>
    </main>
  );
}
