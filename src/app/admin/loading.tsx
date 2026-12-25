import { Skeleton } from "@/components/ui/skeleton";

// État de chargement du segment admin (maquette piste C, structure UX §6) : squelette de la tête
// de page, des 4 indicateurs et de 4 lignes de liste, dans une region aria-busy. Le layout admin
// pose .tf-admin (jetons Gazette) autour ; ce fichier enveloppe la page et ses sous-pages le temps
// de leur rendu serveur.
export default function AdminLoading() {
  return (
    <main className="tf-admin-main" aria-busy="true">
      <p className="tf-sr-only" role="status">
        Chargement en cours…
      </p>
      <div className="tf-page-head" aria-hidden="true">
        <div>
          <Skeleton className="tf-sk-title" />
          <Skeleton className="tf-sk-sub" />
        </div>
      </div>
      <div className="tf-kpis" aria-hidden="true">
        {Array.from({ length: 4 }, (_, index) => (
          <Skeleton key={index} className="tf-sk-kpi" />
        ))}
      </div>
      <div className="tf-skeleton" aria-hidden="true">
        {Array.from({ length: 4 }, (_, index) => (
          <Skeleton key={index} className="tf-sk-row" />
        ))}
      </div>
    </main>
  );
}
