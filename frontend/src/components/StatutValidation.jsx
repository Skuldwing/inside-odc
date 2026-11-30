import { AlertTriangle, CheckCircle2, Clock, RotateCcw, XCircle } from "lucide-react";

/* Où en est la déclaration d'une activité : le partenaire déclare, un
   administrateur ODC valide, signale ou rejette. Un partenaire ne voit que ce
   statut ; le score et les contrôles automatiques restent aux
   administrateurs.

   Rouge : rejetée ou signalée par ODC, elle attend une correction.
   Orange : en attente de validation — et, après une correction, on le dit. */
const STATUTS = {
  validee: { label: "Validée par ODC", cls: "bg-emerald-50 border-emerald-200 text-emerald-700", Icone: CheckCircle2 },
  rejetee: { label: "Rejetée par ODC", cls: "bg-red-50 border-red-200 text-red-700", Icone: XCircle },
  signalee: { label: "Signalée par ODC", cls: "bg-red-50 border-red-200 text-red-700", Icone: AlertTriangle },
  corrigee: { label: "Corrigée — en attente de validation", cls: "bg-amber-50 border-amber-200 text-amber-700", Icone: RotateCcw },
  a_verifier: { label: "En attente de validation", cls: "bg-amber-50 border-amber-200 text-amber-700", Icone: Clock },
};

/* La clé d'affichage d'une activité : le statut, précisé par la nature de la
   remarque d'ODC et par une correction en attente. */
export function etatValidation(statut, type, corrigeeLe) {
  if (statut === "rejetee") return type === "signalement" ? "signalee" : "rejetee";
  if (statut === "a_verifier" && corrigeeLe) return "corrigee";
  return STATUTS[statut] ? statut : "a_verifier";
}

export default function StatutValidation({ statut, type = null, corrigeeLe = null, score, admin = false, className = "" }) {
  const s = STATUTS[etatValidation(statut, type, corrigeeLe)];
  const { Icone } = s;
  const avecScore = admin && score != null && Number.isFinite(Number(score));
  return (
    <span
      className={`badge inline-flex items-center gap-1 text-xs font-medium ${s.cls} ${className}`}
      title={avecScore ? `Complétude du dossier : ${Math.round(Number(score))} %` : undefined}
    >
      <Icone className="h-3 w-3" aria-hidden="true" />
      {s.label}
      {avecScore && <span className="font-normal opacity-75">· {Math.round(Number(score))} %</span>}
    </span>
  );
}
