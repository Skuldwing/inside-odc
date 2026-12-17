import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ClipboardList, ListChecks, Pencil, QrCode } from "lucide-react";
import api from "../api";
import FenetreQrFormulaire from "../pages/formulaires/FenetreQrFormulaire";
import TraiterListe from "../pages/formulaires/TraiterListe";

/**
 * Les formulaires mis en activité sur cette activité, sur sa fiche.
 *
 * Leurs réponses ne sont pas dans la liste de présences tant qu'un
 * administrateur ne les a pas traitées : la carte dit combien attendent, et
 * le traitement s'ouvre d'ici. Réservée aux administrateurs, comme le
 * traitement lui-même. Rien ne s'affiche quand aucun formulaire n'est
 * rattaché.
 */
export default function FormulairesActivite({ activityId, activite, onTraite }) {
  const [formulaires, setFormulaires] = useState([]);
  const [traiter, setTraiter] = useState(null);
  const [qr, setQr] = useState(null);

  const charger = () => {
    api.get(`/forms/par-activite/${activityId}`)
      .then((r) => setFormulaires(r.data || []))
      .catch(() => setFormulaires([]));
  };
  useEffect(charger, [activityId]);

  if (!formulaires.length) return null;

  return (
    <div className="card space-y-3 p-5">
      <h3 className="flex items-center gap-2 text-base font-bold text-slate-900">
        <ClipboardList className="h-5 w-5 text-orange-500" aria-hidden="true" />
        Formulaire{formulaires.length > 1 ? "s" : ""} de l&apos;activité
      </h3>
      <p className="text-xs text-slate-500">
        Les réponses n&apos;entrent dans la liste de présences — et dans les chiffres — qu&apos;une fois
        traitées : mises au format des listes, vérifiées, puis importées.
      </p>
      <ul className="divide-y divide-slate-100 border border-slate-200">
        {formulaires.map((f) => (
          <li key={f.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
            <div className="min-w-0">
              <p className="truncate font-semibold text-slate-900">{f.title}</p>
              <p className="text-xs text-slate-600">
                {f.status === "active" ? "En ligne" : "Brouillon"} ·{" "}
                <strong className={f.a_traiter ? "text-orange-700" : ""}>{f.a_traiter} à traiter</strong>
                {f.traitees > 0 && ` · ${f.traitees} dans la liste`}
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              {f.a_traiter > 0 && (
                <button type="button" onClick={() => setTraiter(f)} className="btn-primary py-1.5 text-sm">
                  <ListChecks className="h-4 w-4" aria-hidden="true" /> Traiter la liste
                </button>
              )}
              <button type="button" onClick={() => setQr(f)} className="icon-btn" title="QR code" aria-label="QR code">
                <QrCode className="h-4 w-4" aria-hidden="true" />
              </button>
              <Link to={`/formulaires/${f.id}/edit`} className="icon-btn" title="Ouvrir le formulaire" aria-label="Ouvrir le formulaire">
                <Pencil className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          </li>
        ))}
      </ul>

      {qr && <FenetreQrFormulaire form={qr} activite={activite} onClose={() => setQr(null)} />}
      {traiter && (
        <TraiterListe
          formId={traiter.id}
          onClose={() => setTraiter(null)}
          onTraite={() => { charger(); onTraite?.(); }}
        />
      )}
    </div>
  );
}
