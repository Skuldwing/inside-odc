/**
 * Tuile de statistique — la même que celle du tableau de bord, des Activités
 * et des Participants (index.css, « .kpi-tuile ») : libellé, grand chiffre,
 * icône orange, filet en haut. L'audit en avait compté 27 écrites à la main.
 *
 * Le ton colore le chiffre pour les seuls états (succès, alerte, danger) ;
 * « brand » et « neutral » restent noirs, la couleur d'accent étant déjà
 * portée par l'icône.
 */
export default function StatTile({
  label,
  value,
  hint,
  icon: Icon,
  tone = "neutral",
  className = "",
}) {
  const TONES = {
    neutral: "",
    brand: "",
    success: "!text-emerald-700",
    warning: "!text-amber-700",
    danger: "!text-red-700",
  };

  return (
    <div className={`kpi-tuile kpi-tuile-compacte ${className}`}>
      <div className="flex items-start justify-between gap-3">
        <p className="kpi-libelle">{label}</p>
        {Icon && <Icon className="h-4 w-4 shrink-0 text-orange-500" aria-hidden="true" />}
      </div>
      <p className={`kpi-valeur tabular-nums ${TONES[tone] || ""}`}>{value}</p>
      {hint && <p className="kpi-aide">{hint}</p>}
    </div>
  );
}
