import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, CheckCircle2, Download, ScanSearch } from "lucide-react";
import api from "../../api";
import { Modal, useToast, useConfirm } from "../../components/ui";
import { decisionsParDefaut, fusionsDepuis } from "../../components/import/RevueDoublons";
import { ChoixTelleQuelle, ResumeSimulation } from "../../components/import/VerificationImport";
import { dateActivite } from "./helpers";

const ENTETES = [
  ["Nom", "Nom"], ["Prenom", "Prénom"], ["Genre", "Genre"], ["Tranche_age", "Tranche d'âge"],
  ["Email", "Email"], ["Telephone", "Téléphone"], ["Statut", "Statut"], ["Structure", "Structure"],
];

/**
 * Traiter la liste d'un formulaire mis en activité.
 *
 * Les réponses n'entrent dans la liste de l'activité — et donc dans les
 * chiffres — qu'ici, par un administrateur, en trois temps :
 *
 *   1. la correspondance : quelle question remplit quelle colonne des listes
 *      de la plateforme (Nom, Prénom, Genre, Tranche d'âge, Email,
 *      Téléphone, Statut, Structure). La plateforme la propose, on la
 *      corrige ; elle est retenue pour la fois suivante ;
 *   2. la vérification : la liste telle qu'elle va entrer, et ce que
 *      l'import ferait — le même compte rendu, la même revue des doublons
 *      qu'un fichier Excel ;
 *   3. l'import : les réponses sont marquées traitées et ne seront pas
 *      importées deux fois.
 *
 * On peut aussi télécharger la liste au format de la plateforme, la
 * corriger dans Excel et l'importer depuis la fiche de l'activité.
 */
export default function TraiterListe({ formId, onClose, onTraite, onMettreEnActivite }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [infos, setInfos] = useState(null);
  const [erreur, setErreur] = useState("");
  const [correspondance, setCorrespondance] = useState({});
  const [telleQuelle, setTelleQuelle] = useState(false);
  const [sim, setSim] = useState(null);
  const [decisions, setDecisions] = useState({});
  const [verification, setVerification] = useState(false);
  const [recalcul, setRecalcul] = useState(false);
  const [importEnCours, setImportEnCours] = useState(false);
  const [resultat, setResultat] = useState(null);

  const charger = () => {
    setErreur("");
    api.get(`/forms/${formId}/traitement`)
      .then((r) => { setInfos(r.data); setCorrespondance(r.data.correspondance || {}); })
      .catch((e) => setErreur(e?.response?.data?.error || "Les réponses n'ont pas pu être chargées."));
  };
  useEffect(charger, [formId]);

  const questions = infos?.questions || [];
  const libelleQuestion = useMemo(() => Object.fromEntries(questions.map((q) => [q.key, q.label])), [questions]);
  const aUnNom = Boolean(correspondance.nom || correspondance.prenom || correspondance.nom_complet);

  const envoyer = async (simulation, fusions = null) => {
    const r = await api.post(`/forms/${formId}/traitement`, {
      correspondance,
      simulation,
      telle_quelle: telleQuelle,
      fusions,
      jusqua: sim?.jusqua || undefined,
    });
    return r.data;
  };

  const verifier = async () => {
    setVerification(true);
    setErreur("");
    try {
      const s = await api.post(`/forms/${formId}/traitement`, { correspondance, simulation: true, telle_quelle: telleQuelle });
      setDecisions(decisionsParDefaut(s.data?.doublons?.groupes));
      setSim(s.data);
    } catch (e) {
      setErreur(e?.response?.data?.error || "La vérification a échoué.");
    } finally {
      setVerification(false);
    }
  };

  const fusionsChoisies = (d = decisions) => (sim?.doublons ? fusionsDepuis(sim.doublons.groupes, d) : null);

  const changerDecisions = async (d) => {
    setDecisions(d);
    setRecalcul(true);
    setErreur("");
    try {
      setSim(await envoyer(true, fusionsChoisies(d)));
    } catch (e) {
      setErreur(e?.response?.data?.error || "La vérification a échoué.");
    } finally {
      setRecalcul(false);
    }
  };

  const importer = async () => {
    setImportEnCours(true);
    setErreur("");
    try {
      const r = await envoyer(false, fusionsChoisies());
      setResultat(r);
      setSim(null);
      onTraite?.(r);
      /* Les compteurs d'en-tête : ce qui reste (les réponses arrivées
         pendant la vérification) et ce qui est maintenant dans la liste. */
      charger();
    } catch (e) {
      setErreur(e?.response?.data?.error || "L'import a échoué.");
    } finally {
      setImportEnCours(false);
    }
  };

  const telecharger = async () => {
    try {
      const r = await api.get(`/forms/${formId}/liste-conforme.xlsx`, {
        params: { correspondance: JSON.stringify(correspondance) },
        responseType: "blob",
      });
      const url = URL.createObjectURL(r.data);
      const a = document.createElement("a");
      a.href = url;
      a.download = `liste-${infos?.formulaire?.slug || formId}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      toast.error("Le téléchargement de la liste a échoué.");
    }
  };

  const marquerTraitees = async () => {
    const n = infos?.a_traiter || 0;
    const ok = await confirm({
      title: `Marquer ${n} réponse${n > 1 ? "s" : ""} comme traitée${n > 1 ? "s" : ""} ?`,
      body: "À faire seulement si la liste a déjà été importée autrement — par exemple corrigée dans Excel puis importée depuis la fiche de l'activité. Ces réponses ne seront plus proposées au traitement.",
    });
    if (!ok) return;
    try {
      const r = await api.post(`/forms/${formId}/traitement/marquer`, {});
      toast.success(`${r.data?.marquees || 0} réponse(s) marquée(s) traitée(s).`);
      onTraite?.(null);
      charger();
    } catch {
      toast.error("L'opération a échoué.");
    }
  };

  const activite = infos?.activite;

  return (
    <Modal open onClose={onClose} title="Traiter la liste du formulaire" maxWidth="max-w-4xl">
      {!infos ? (
        erreur ? <p className="border-l-4 border-red-700 bg-red-50 px-3 py-2 text-sm font-semibold text-red-800">{erreur}</p>
          : <p className="text-sm text-slate-500">Chargement…</p>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3 border-l-4 border-[#FF7900] bg-slate-50 px-4 py-3 dark:bg-slate-800">
            <div className="min-w-0">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-500">Formulaire</p>
              <p className="font-bold text-slate-900 dark:text-white">{infos.formulaire.title}</p>
              <p className="mt-1 text-sm text-slate-700 dark:text-slate-200">
                {activite ? (
                  <>Activité : <strong>{activite.title}</strong>{activite.activity_date ? ` — ${dateActivite(activite.activity_date)}` : ""}</>
                ) : "Pas encore rattaché à une activité."}
              </p>
            </div>
            <div className="text-right text-sm">
              <p><strong className="text-xl tabular-nums text-orange-700">{infos.a_traiter}</strong> à traiter</p>
              {infos.traitees > 0 && <p className="text-xs text-slate-500">{infos.traitees} déjà traitée{infos.traitees > 1 ? "s" : ""}</p>}
            </div>
          </div>

          {erreur && <p className="border-l-4 border-red-700 bg-red-50 px-3 py-2 text-sm font-semibold text-red-800" role="alert">{erreur}</p>}

          {resultat ? (
            <div className="space-y-3">
              <div className="flex items-start gap-3 border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
                <div className="space-y-1">
                  <p className="font-bold">Liste importée dans « {resultat.activite} ».</p>
                  <p>
                    {resultat.reponses_traitees} réponse{resultat.reponses_traitees > 1 ? "s" : ""} traitée{resultat.reponses_traitees > 1 ? "s" : ""} —{" "}
                    <strong>{resultat.participants_importes}</strong> inscription{resultat.participants_importes > 1 ? "s" : ""} ajoutée{resultat.participants_importes > 1 ? "s" : ""}.
                  </p>
                  {resultat.doublons_dans_activite > 0 && <p className="text-xs">{resultat.doublons_dans_activite} personne(s) déjà inscrite(s) à l&apos;activité.</p>}
                  {resultat.doublons_reunis?.length > 0 && <p className="text-xs">{resultat.doublons_reunis.length} réponse(s) réunie(s) à une autre : la même personne a répondu plusieurs fois.</p>}
                  {resultat.lignes_incompletes?.length > 0 && <p className="text-xs text-amber-800">{resultat.lignes_incompletes.length} personne(s) sans nom ou sans prénom — à compléter dans Participants.</p>}
                </div>
              </div>
              {infos.a_traiter > 0 && (
                <p className="text-sm text-slate-700 dark:text-slate-200">
                  {infos.a_traiter} réponse{infos.a_traiter > 1 ? "s sont arrivées" : " est arrivée"} pendant la vérification.{" "}
                  <button type="button" onClick={() => setResultat(null)} className="font-bold text-[#F16E00] hover:underline">
                    {infos.a_traiter > 1 ? "Les traiter" : "La traiter"}
                  </button>
                </p>
              )}
              <div className="flex flex-wrap justify-end gap-2">
                <Link to={`/activities/${resultat.activity_id}`} className="btn-secondary">
                  Voir l&apos;activité <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
                <button type="button" onClick={onClose} className="btn-primary">Fermer</button>
              </div>
            </div>
          ) : !activite ? (
            <div className="space-y-3">
              <p className="text-sm text-slate-700 dark:text-slate-200">
                Les réponses entrent dans la liste d&apos;une activité. Rattachez d&apos;abord ce formulaire à
                une activité — existante, ou créée pour l&apos;occasion.
              </p>
              {onMettreEnActivite && (
                <div className="flex justify-end">
                  <button type="button" onClick={onMettreEnActivite} className="btn-primary">Mettre en activité</button>
                </div>
              )}
            </div>
          ) : infos.a_traiter === 0 ? (
            <p className="border border-slate-200 bg-white px-4 py-6 text-center text-sm text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300">
              Aucune réponse en attente. Les nouvelles réponses apparaîtront ici.
            </p>
          ) : sim ? (
            <div className="space-y-3">
              <div>
                <p className="mb-1.5 text-sm font-bold text-slate-900 dark:text-white">
                  La liste telle qu&apos;elle va entrer
                  {sim.total_lignes > sim.apercu.length ? ` (${sim.apercu.length} premières lignes sur ${sim.total_lignes})` : ""}
                </p>
                <div className="max-h-72 overflow-auto border border-slate-200 dark:border-slate-700">
                  <table className="w-full min-w-[720px] text-left text-xs">
                    <thead className="sticky top-0 bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                      <tr>
                        <th className="px-2 py-1.5 font-semibold">Ligne</th>
                        {ENTETES.map(([cle, libelle]) => <th key={cle} className="px-2 py-1.5 font-semibold">{libelle}</th>)}
                      </tr>
                    </thead>
                    <tbody>
                      {sim.apercu.map((l) => (
                        <tr key={l.ligne} className="border-t border-slate-100 dark:border-slate-800">
                          <td className="px-2 py-1 tabular-nums text-slate-500">{l.ligne}</td>
                          {ENTETES.map(([cle]) => (
                            <td key={cle} className={`px-2 py-1 ${!l[cle] && (cle === "Nom" || cle === "Prenom") ? "bg-amber-50" : ""}`}>{l[cle] || "—"}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
              <ResumeSimulation
                sim={sim}
                importing={importEnCours}
                decisions={decisions}
                onDecisions={changerDecisions}
                telleQuelle={telleQuelle}
                recalcul={recalcul}
                libelleLignes="réponses à traiter"
                source="cette liste"
                onAnnuler={() => setSim(null)}
                onImporter={importer}
              />
            </div>
          ) : (
            <div className="space-y-3">
              <div>
                <p className="text-sm font-bold text-slate-900 dark:text-white">Quelle question remplit quelle colonne de la liste ?</p>
                <p className="text-xs text-slate-500">
                  {infos.correspondance_retenue
                    ? "Celle du dernier traitement, reprise telle quelle. Corrigez-la si le formulaire a changé."
                    : "Proposée d'après les intitulés des questions. Vérifiez-la : c'est elle qui fait la liste."}
                </p>
              </div>
              <div className="divide-y divide-slate-100 border border-slate-200 dark:divide-slate-800 dark:border-slate-700">
                {infos.colonnes.map((c) => (
                  <label key={c.champ} className="grid items-center gap-2 px-3 py-2 sm:grid-cols-[13rem_1fr]">
                    <span>
                      <span className="block text-sm font-semibold text-slate-800 dark:text-slate-100">{c.libelle}</span>
                      {c.aide && <span className="block text-[11px] leading-tight text-slate-500">{c.aide}</span>}
                    </span>
                    <select
                      className="input text-sm"
                      value={correspondance[c.champ] || ""}
                      onChange={(e) => setCorrespondance((m) => {
                        const n = { ...m };
                        if (e.target.value) n[c.champ] = e.target.value; else delete n[c.champ];
                        return n;
                      })}
                    >
                      <option value="">— Aucune question —</option>
                      {questions.map((q) => <option key={q.key} value={q.key}>{q.label}</option>)}
                    </select>
                  </label>
                ))}
              </div>
              {!aUnNom && (
                <p className="text-xs font-semibold text-amber-800">
                  Indiquez au moins la question qui donne le nom de la personne (Nom, Prénom ou Nom complet).
                </p>
              )}
              {correspondance.nom_complet && (correspondance.nom || correspondance.prenom) && (
                <p className="text-xs text-slate-500">
                  « {libelleQuestion[correspondance.nom_complet]} » ne servira que si le nom ou le prénom manque.
                </p>
              )}

              <ChoixTelleQuelle valeur={telleQuelle} onChange={setTelleQuelle} unite="Une réponse" />

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={telecharger} className="btn-secondary text-sm">
                    <Download className="h-4 w-4" aria-hidden="true" /> Télécharger la liste (.xlsx)
                  </button>
                  <button type="button" onClick={marquerTraitees} className="btn-ghost border border-slate-300 text-sm">
                    Déjà importée autrement…
                  </button>
                </div>
                <button type="button" onClick={verifier} disabled={!aUnNom || verification} className="btn-primary text-sm disabled:opacity-50">
                  <ScanSearch className="h-4 w-4" aria-hidden="true" />
                  {verification ? "Vérification…" : "Vérifier ce que ça va faire"}
                </button>
              </div>
              <p className="text-xs text-slate-500">
                Rien n&apos;est écrit avant « Importer » : la vérification joue l&apos;import puis l&apos;annule.
                Tant qu&apos;elles ne sont pas importées, ces réponses ne comptent dans aucun chiffre.
              </p>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
