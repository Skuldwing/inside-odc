import { useCallback, useEffect, useState } from "react";
import { ClipboardCheck, Download, ExternalLink, FileText, Image as ImageIcon, Loader2, Trash2, Upload } from "lucide-react";
import api from "../api";
import { useAuth } from "../auth/useAuth";
import { useConfirm, useToast } from "./ui";

/**
 * Les feuilles de présence signées, sur papier, jointes à l'activité.
 *
 * Le partenaire garde l'original ; il en dépose ici le scan (PDF) ou la
 * photo. La liste importée dit qui était là, la feuille signée le prouve :
 * c'est ce qu'un administrateur ouvre quand il vérifie l'activité.
 *
 * Déposer une feuille est une modification de l'activité : elle entre au
 * journal, et sur une activité rejetée ou signalée, elle la remet en attente
 * de validation (onChange recharge la fiche pour que l'écran le montre).
 */
const ACCEPTES = "application/pdf,.pdf,image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif";

function taille(octets) {
  const n = Number(octets || 0);
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1).replace(".", ",")} Mo`;
  return `${Math.max(1, Math.round(n / 1024))} Ko`;
}

function dateCourte(d) {
  try {
    return new Date(d).toLocaleDateString("fr-FR", { day: "2-digit", month: "short", year: "numeric" });
  } catch {
    return "";
  }
}

export default function FeuillesPresence({ activityId, enLecture, onChange }) {
  const { user, isAdmin } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  const [etat, setEtat] = useState({ feuilles: [], max: 10, chargement: true, erreur: "" });
  const [envoi, setEnvoi] = useState(false);
  const [retrait, setRetrait] = useState(null);

  const charger = useCallback(async () => {
    try {
      const { data } = await api.get(`/activities/${activityId}/feuilles`);
      setEtat({ feuilles: data.feuilles || [], max: data.max || 10, chargement: false, erreur: "" });
    } catch (err) {
      setEtat((e) => ({ ...e, chargement: false, erreur: err?.response?.data?.error || "Feuilles indisponibles." }));
    }
  }, [activityId]);

  useEffect(() => {
    charger();
  }, [charger]);

  const deposer = async (e) => {
    const fichiers = Array.from(e.target.files || []);
    e.target.value = "";
    if (!fichiers.length) return;
    const fd = new FormData();
    fichiers.forEach((f) => fd.append("feuilles", f));
    setEnvoi(true);
    try {
      const { data } = await api.post(`/activities/${activityId}/feuilles`, fd, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      const n = data?.ajoutees?.length || fichiers.length;
      toast.success(n > 1 ? `${n} feuilles de présence ajoutées.` : "Feuille de présence ajoutée.");
      await charger();
      onChange?.();
    } catch (err) {
      toast.error(err?.response?.data?.error || "La feuille n'a pas pu être ajoutée.");
    } finally {
      setEnvoi(false);
    }
  };

  const retirer = async (f) => {
    const ok = await confirm({
      title: "Retirer cette feuille de présence ?",
      body: `« ${f.nom_fichier} » ne sera plus jointe à l'activité. Gardez l'original papier.`,
      confirmLabel: "Retirer",
      danger: true,
    });
    if (!ok) return;
    setRetrait(f.id);
    try {
      await api.delete(`/activities/${activityId}/feuilles/${f.id}`);
      toast.success("Feuille retirée.");
      await charger();
      onChange?.();
    } catch (err) {
      toast.error(err?.response?.data?.error || "La feuille n'a pas pu être retirée.");
    } finally {
      setRetrait(null);
    }
  };

  const base = `${api.defaults.baseURL || ""}/activities/${activityId}/feuilles`;
  const { feuilles, max, chargement, erreur } = etat;
  const plein = feuilles.length >= max;

  return (
    <div className="card p-5 space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-bold text-slate-900 text-base flex items-center gap-2">
          <ClipboardCheck className="w-5 h-5 text-orange-500" />
          Feuilles de présence signées ({feuilles.length})
        </h3>
        {!enLecture && (
          <label
            className={`btn-secondary text-xs py-1.5 px-2.5 flex items-center gap-1 ${plein || envoi ? "opacity-50 cursor-not-allowed" : "cursor-pointer"}`}
            title={plein ? `${max} feuilles au plus par activité` : "PDF ou image, 10 Mo au plus par fichier"}
          >
            {envoi ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
            <span>{envoi ? "Ajout..." : "Ajouter (PDF ou image)"}</span>
            <input
              type="file"
              accept={ACCEPTES}
              multiple
              className="hidden"
              disabled={plein || envoi}
              onChange={deposer}
            />
          </label>
        )}
      </div>

      {chargement ? (
        <p className="text-xs text-slate-500 flex items-center gap-1.5">
          <Loader2 className="w-3.5 h-3.5 animate-spin" /> Chargement…
        </p>
      ) : erreur ? (
        <p className="text-xs text-red-700">{erreur}</p>
      ) : feuilles.length === 0 ? (
        <div className="p-6 text-center text-slate-500 border border-dashed rounded-xl">
          <ClipboardCheck className="w-8 h-8 text-slate-300 mx-auto mb-1" />
          <p className="text-xs">Aucune feuille de présence jointe.</p>
          {!enLecture && (
            <p className="mt-1 text-[11px] text-slate-400">
              Scannez la feuille signée (PDF) ou photographiez-la, puis ajoutez-la ici. Gardez l&apos;original.
            </p>
          )}
        </div>
      ) : (
        <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
          {feuilles.map((f) => {
            const pdf = f.mime_type === "application/pdf";
            const Icone = pdf ? FileText : ImageIcon;
            const peutRetirer = !enLecture && (isAdmin || (user?.id != null && Number(f.depose_par) === Number(user.id)));
            return (
              <li key={f.id} className="flex items-center gap-3 px-3 py-2">
                <div className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${pdf ? "bg-red-50 text-red-600" : "bg-sky-50 text-sky-600"}`}>
                  <Icone className="w-4 h-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <a
                    href={`${base}/${f.id}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block truncate text-sm font-medium text-slate-900 hover:text-orange-700 hover:underline"
                    title={`Ouvrir ${f.nom_fichier}`}
                  >
                    {f.nom_fichier}
                  </a>
                  <p className="text-[11px] text-slate-500">
                    {pdf ? "PDF" : "Image"} · {taille(f.taille)} · {dateCourte(f.depose_le)}
                    {f.depose_par_nom ? ` · ${f.depose_par_nom}` : ""}
                  </p>
                </div>
                <a href={`${base}/${f.id}`} target="_blank" rel="noopener noreferrer" className="icon-btn h-7 w-7" title="Ouvrir" aria-label={`Ouvrir ${f.nom_fichier}`}>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
                <a href={`${base}/${f.id}?telecharger=1`} className="icon-btn h-7 w-7" title="Télécharger" aria-label={`Télécharger ${f.nom_fichier}`}>
                  <Download className="w-3.5 h-3.5" />
                </a>
                {peutRetirer && (
                  <button
                    type="button"
                    onClick={() => retirer(f)}
                    disabled={retrait === f.id}
                    className="icon-btn h-7 w-7 text-red-600 hover:bg-red-50 disabled:opacity-50"
                    title="Retirer"
                    aria-label={`Retirer ${f.nom_fichier}`}
                  >
                    {retrait === f.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
