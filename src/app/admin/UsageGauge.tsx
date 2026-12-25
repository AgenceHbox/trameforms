// Jauge d'usage (Plan & usage, Mon compte). La valeur est écrite en toutes lettres ; la barre n'en est
// que l'image (aria-hidden). Au-delà de 90 % la barre passe en couleur d'erreur, doublée du texte
// « limite presque atteinte ».

export type Gauge = { value: number; limit: number | "unlimited" };

const formatCount = (value: number) => value.toLocaleString("fr-FR");

export default function GaugeRow({
  label,
  gauge,
  format = formatCount,
}: {
  label: string;
  gauge: Gauge;
  format?: (value: number) => string;
}) {
  const pct = gauge.limit === "unlimited" ? 0 : Math.min(100, Math.round((gauge.value / Math.max(1, gauge.limit)) * 100));
  const high = gauge.limit !== "unlimited" && pct >= 90;
  return (
    <div className="tf-gauge">
      <div className="tf-gauge-head">
        <span className="tf-gauge-label">{label}</span>
        <span className="tf-gauge-value">
          {format(gauge.value)} sur {gauge.limit === "unlimited" ? "illimité" : format(gauge.limit)}
          {high && <span className="tf-gauge-alert"> · limite presque atteinte</span>}
        </span>
      </div>
      {gauge.limit !== "unlimited" && (
        <div className="tf-gauge-bar" data-high={high} aria-hidden="true">
          <span style={{ width: `${pct}%` }} />
        </div>
      )}
    </div>
  );
}
