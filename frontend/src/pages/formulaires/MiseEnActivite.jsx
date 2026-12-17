import { useEffect, useState } from "react";
import { CalendarDays, Link2Off, MapPin, Search } from "lucide-react";
import api from "../../api";
import { Modal, useToast, useConfirm } from "../../components/ui";
import { dateActivite } from "./helpers";

const HEURE = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * Mettre un formulaire en activité.
 *
 * Le formulaire devient l'inscription ou l'émargement d'une activité : une
 * activité qui existe déjà, ou une nouvelle, créée ici avec ce qu'une
 * activité exige (intitulé, date, heures) et ce qui la situe (lieu, mode,
 * dispositif, partenaire).
 *
 * Les réponses n'entrent pas pour autant dans la liste de l'activité ni dans
 * les chiffres : elles attendent qu'un administrateur les traite.
 */
export default function MiseEnActivite({ form, activite, onClose, onLie }) {
  const toast = useToast();
  const confirm = useConfirm();
  /* L'activité est le plus souvent déjà au planning : on la cherche d'abord. */
  const [mode, setMode] = useState("existante");
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState("");

  /* Une activité existante */
  const [q, setQ] = useState("");
  const [proposees, setProposees] = useState([]);
  const [chargement, setChargement] = useState(false);
  const [choisie, setChoisie] = useState(activite?.id ? String(activite.id) : "");

  /* Une nouvelle activité */
  const [nouvelle, setNouvelle] = useState({
    title: form.title || "",
    activity_date: "",
    start_time: "",
    end_time: "",
    location: "",
    mode: "presentiel",
    device_id: "",
    partner_id: "",
  });
  const [dispositifs, setDispositifs] = useState([]);
  const [partenaires, setPartenaires] = useState([]);
  const maj = (patch) => setNouvelle((n) => ({ ...n, ...patch }));

  useEffect(() => {
    if (mode !== "existante") return undefined;
    setChargement(true);
    const t = setTimeout(() => {
      api.get("/forms/activites-proposees", { params: { q: q.trim() } })
        .then((r) => setProposees(r.data || []))
        .catch(() => setProposees([]))
        .finally(() => setChargement(false));
    }, 300);
    return () => clearTimeout(t);
  }, [mode, q]);

  useEffect(() => {
    if (mode !== "nouvelle" || dispositifs.length || partenaires.length) return;
    api.get("/devices").then((r) => setDispositifs(r.data || [])).catch(() => {});
    api.get("/partners").then((r) => setPartenaires(r.data || [])).catch(() => {});
  }, [mode, dispositifs.length, partenaires.length]);

  const lier = async (activityId) => {
    const r = await api.put(`/forms/${form.id}/activite`, { activity_id: activityId });
    return r.data?.activite || null;
  };

  const valider = async () => {
    setErreur("");
    if (mode === "existante") {
      if (!choisie) { setErreur("Choisissez une activité."); return; }
      setEnvoi(true);
      try {
        const a = await lier(Number(choisie));
        toast.success("Formulaire rattaché à l'activité.");
        onLie(a);
      } catch (e) {
        setErreur(e?.response?.data?.error || "Le rattachement a échoué.");
      } finally {
        setEnvoi(false);
      }
      return;
    }

    const n = nouvelle;
    if (!n.title.trim()) { setErreur("Donnez un intitulé à l'activité."); return; }
    if (!n.activity_date) { setErreur("Indiquez la date de l'activité."); return; }
    if (!HEURE.test(n.start_time) || !HEURE.test(n.end_time) || n.end_time <= n.start_time) {
      setErreur("Les heures de début et de fin sont obligatoires, et la fin vient après le début.");
      return;
    }
    setEnvoi(true);
    try {
      const creee = await api.post("/activities", {
        title: n.title.trim(),
        activity_date: n.activity_date,
        start_time: n.start_time,
        end_time: n.end_time,
        location: n.location.trim() || null,
        mode: n.mode,
        device_id: n.device_id || null,
        partner_id: n.partner_id || null,
      });
      const a = await lier(creee.data.id);
      toast.success("Activité créée, et formulaire rattaché.");
      onLie(a);
    } catch (e) {
      setErreur(e?.response?.data?.error || "La création de l'activité a échoué.");
    } finally {
      setEnvoi(false);
    }
  };

  const detacher = async () => {
    const ok = await confirm({
      title: "Détacher le formulaire de son activité ?",
      body: "Les réponses déjà traitées restent dans la liste de l'activité. Les autres attendront un nouveau rattachement.",
    });
    if (!ok) return;
    setEnvoi(true);
    try {
      await lier(null);
      toast.success("Formulaire détaché.");
      onLie(null);
    } catch (e) {
      setErreur(e?.response?.data?.error || "Le détachement a échoué.");
    } finally {
      setEnvoi(false);
    }
  };

  return (
    <Modal open onClose={onClose} title="Mettre le formulaire en activité" maxWidth="max-w-2xl">
      <div className="space-y-4">
        <p className="text-sm text-slate-600 dark:text-slate-300">
          Les réponses de « {form.title} » serviront de liste à l&apos;activité. Elles ne comptent
          dans les chiffres qu&apos;une fois <strong>traitées par un administrateur</strong> : mises au
          format des listes de la plateforme, vérifiées, puis importées.
        </p>

        {activite && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-l-4 border-[#FF7900] bg-slate-50 px-4 py-3 dark:bg-slate-800">
            <div className="min-w-0">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-500">Activité actuelle</p>
              <p className="truncate font-bold text-slate-900 dark:text-white">{activite.title}</p>
              <p className="text-xs text-slate-600 dark:text-slate-300">{dateActivite(activite.activity_date)}</p>
            </div>
            <button type="button" onClick={detacher} disabled={envoi} className="btn-secondary py-1.5 text-sm">
              <Link2Off className="h-4 w-4" aria-hidden="true" /> Détacher
            </button>
          </div>
        )}

        <div className="segment" role="group" aria-label="Quelle activité ?">
          {[["existante", "Une activité existante"], ["nouvelle", "Créer l'activité"]].map(([v, l]) => (
            <button key={v} type="button" onClick={() => { setMode(v); setErreur(""); }} className={`segment-bouton ${mode === v ? "segment-bouton-actif" : ""}`}>
              {l}
            </button>
          ))}
        </div>

        {mode === "existante" ? (
          <div className="space-y-2">
            <label className="relative block">
              <span className="sr-only">Rechercher une activité</span>
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" aria-hidden="true" />
              <input type="search" className="input pl-9" placeholder="Rechercher par intitulé…" value={q} onChange={(e) => setQ(e.target.value)} />
            </label>
            <div className="max-h-72 overflow-y-auto border border-slate-200 dark:border-slate-700" role="radiogroup" aria-label="Activités">
              {chargement && !proposees.length ? (
                <p className="p-4 text-sm text-slate-500">Chargement…</p>
              ) : !proposees.length ? (
                <p className="p-4 text-sm text-slate-500">
                  {q.trim() ? "Aucune activité ne porte ce nom." : "Aucune activité proche d'aujourd'hui. Cherchez par intitulé, ou créez-la."}
                </p>
              ) : proposees.map((a) => (
                <label key={a.id} className={`flex cursor-pointer items-start gap-3 border-b border-slate-100 px-3 py-2.5 last:border-0 dark:border-slate-800 ${choisie === String(a.id) ? "bg-orange-50 dark:bg-slate-800" : "hover:bg-slate-50 dark:hover:bg-slate-800"}`}>
                  <input type="radio" name="activite" className="mt-1 accent-orange-600" checked={choisie === String(a.id)} onChange={() => setChoisie(String(a.id))} />
                  <span className="min-w-0">
                    <span className="block font-semibold text-slate-900 dark:text-white">{a.title}</span>
                    <span className="flex flex-wrap gap-x-3 text-xs text-slate-600 dark:text-slate-300">
                      <span className="inline-flex items-center gap-1"><CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />{dateActivite(a.activity_date)}{a.start_time ? ` · ${String(a.start_time).slice(0, 5)}` : ""}</span>
                      {a.location && <span className="inline-flex items-center gap-1"><MapPin className="h-3.5 w-3.5" aria-hidden="true" />{a.location}</span>}
                      {a.partner_name && <span>{a.partner_name}</span>}
                    </span>
                  </span>
                </label>
              ))}
            </div>
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="sm:col-span-2">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">Intitulé de l&apos;activité <span className="text-orange-600">*</span></span>
              <input className="input mt-1" value={nouvelle.title} onChange={(e) => maj({ title: e.target.value })} maxLength={200} />
            </label>
            <label>
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">Date <span className="text-orange-600">*</span></span>
              <input type="date" className="input mt-1" value={nouvelle.activity_date} onChange={(e) => maj({ activity_date: e.target.value })} />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label>
                <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">Début <span className="text-orange-600">*</span></span>
                <input type="time" className="input mt-1" value={nouvelle.start_time} onChange={(e) => maj({ start_time: e.target.value })} />
              </label>
              <label>
                <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">Fin <span className="text-orange-600">*</span></span>
                <input type="time" className="input mt-1" value={nouvelle.end_time} onChange={(e) => maj({ end_time: e.target.value })} />
              </label>
            </div>
            <label className="sm:col-span-2">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">Lieu</span>
              <input className="input mt-1" value={nouvelle.location} onChange={(e) => maj({ location: e.target.value })} placeholder="Ex. Orange Digital Center, Dakar" maxLength={200} />
            </label>
            <div className="sm:col-span-2">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">Mode</span>
              <div className="segment mt-1" role="group" aria-label="Mode">
                {[["presentiel", "Présentiel"], ["ligne", "En ligne"]].map(([v, l]) => (
                  <button key={v} type="button" onClick={() => maj({ mode: v })} className={`segment-bouton ${nouvelle.mode === v ? "segment-bouton-actif" : ""}`}>{l}</button>
                ))}
              </div>
            </div>
            <label>
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">Dispositif</span>
              <select className="input mt-1" value={nouvelle.device_id} onChange={(e) => maj({ device_id: e.target.value })}>
                <option value="">— Aucun —</option>
                {dispositifs.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </label>
            <label>
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">Partenaire</span>
              <select className="input mt-1" value={nouvelle.partner_id} onChange={(e) => maj({ partner_id: e.target.value })}>
                <option value="">— Aucun —</option>
                {partenaires.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>
            <p className="text-xs text-slate-500 sm:col-span-2">
              Le reste (description, rapport, tâches) se complète ensuite depuis la fiche de l&apos;activité.
            </p>
          </div>
        )}

        {erreur && <p className="border-l-4 border-red-700 bg-red-50 px-3 py-2 text-sm font-semibold text-red-800" role="alert">{erreur}</p>}

        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" onClick={onClose} className="btn-secondary">Annuler</button>
          <button type="button" onClick={valider} disabled={envoi} className="btn-primary disabled:opacity-50">
            {envoi ? "Un instant…" : mode === "existante" ? "Rattacher à cette activité" : "Créer l'activité et rattacher"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
