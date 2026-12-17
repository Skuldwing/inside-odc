import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  Plus, FileText, Pencil, Trash2, Link2, ExternalLink, Copy, Users, Search, Radio, Inbox,
  QrCode, CalendarCheck, ListChecks,
} from "lucide-react";
import api from "../api";
import AdminPinGate from "../components/AdminPinGate";
import { PageHeader, StatTile, useToast, useConfirm } from "../components/ui";
import FenetreQrFormulaire from "./formulaires/FenetreQrFormulaire";
import MiseEnActivite from "./formulaires/MiseEnActivite";
import TraiterListe from "./formulaires/TraiterListe";
import { dateActivite } from "./formulaires/helpers";

/* L'activité d'un formulaire, telle que la liste la porte. */
const activiteDuFormulaire = (f) =>
  f.activity_id ? { id: f.activity_id, title: f.activity_title, activity_date: f.activity_date } : null;

/* L'introduction d'un formulaire est du HTML (éditeur de texte riche) : la
   carte n'en montre que le texte. DOMParser ne lance aucun script. */
function texteSeul(html) {
  if (!html) return "";
  try {
    return (new DOMParser().parseFromString(String(html), "text/html").body.textContent || "").replace(/\s+/g, " ").trim();
  } catch {
    return String(html).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  }
}

function dateCourte(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" });
}

function Interrupteur({ actif, onClick, titre }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={actif}
      title={titre}
      onClick={onClick}
      className={`relative h-6 w-11 shrink-0 border-2 transition-colors ${actif ? "border-orange-500 bg-orange-500" : "border-slate-400 bg-white dark:bg-slate-800"}`}
    >
      <span className={`absolute top-0.5 h-4 w-4 transition-all ${actif ? "left-[22px] bg-black" : "left-0.5 bg-slate-400"}`} />
    </button>
  );
}

function CarteFormulaire({ form, onEdit, onDelete, onCopyLink, onToggleStatus, onDuplicate, onQr, onActivite, onTraiter }) {
  const enLigne = form.status === "active";
  const reponses = Number(form.submissions_count || 0);
  const aTraiter = Number(form.a_traiter || 0);
  const enActivite = Boolean(form.activity_id);
  const resume = texteSeul(form.description);
  return (
    <article className={`flex flex-col border border-slate-300 border-t-4 bg-white dark:border-slate-700 dark:bg-slate-900 ${enLigne ? "!border-t-orange-500" : "!border-t-slate-400"}`}>
      <div className="flex flex-1 flex-col gap-2 p-4">
        <div className="flex items-center justify-between gap-3">
          <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
            <span className={`h-2 w-2 ${enLigne ? "bg-emerald-500" : "bg-slate-400"}`} aria-hidden="true" />
            {enLigne ? "En ligne" : "Brouillon"}
          </span>
          <Interrupteur actif={enLigne} onClick={() => onToggleStatus(form)} titre={enLigne ? "Repasser en brouillon" : "Mettre en ligne"} />
        </div>
        <button type="button" onClick={() => onEdit(form.id)} className="text-left">
          <h3 className="line-clamp-2 text-lg font-bold leading-snug text-slate-900 hover:text-[#F16E00] dark:text-white">{form.title}</h3>
        </button>
        <p className="truncate font-mono text-xs text-slate-500">/f/{form.slug}</p>
        {resume && <p className="line-clamp-2 text-sm text-slate-600 dark:text-slate-300">{resume}</p>}
        {enActivite ? (
          <button
            type="button"
            onClick={() => onActivite(form)}
            className="mt-auto flex items-start gap-2 border-l-4 border-[#FF7900] bg-slate-50 px-3 py-2 text-left text-sm hover:bg-orange-50 dark:bg-slate-800 dark:hover:bg-slate-700"
            title="Changer d'activité"
          >
            <CalendarCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#F16E00]" aria-hidden="true" />
            <span className="min-w-0">
              <span className="block truncate font-semibold text-slate-900 dark:text-white">{form.activity_title}</span>
              <span className="block text-xs text-slate-600 dark:text-slate-300">{dateActivite(form.activity_date)}</span>
            </span>
          </button>
        ) : (
          <button type="button" onClick={() => onActivite(form)} className="mt-auto self-start text-sm font-bold text-[#F16E00] hover:underline">
            + Mettre en activité
          </button>
        )}
      </div>

      <dl className="grid grid-cols-2 border-t border-slate-200 text-sm dark:border-slate-700">
        <div className="border-r border-slate-200 px-4 py-2.5 dark:border-slate-700">
          <dt className="text-xs text-slate-500">Réponses</dt>
          <dd className="text-xl font-bold tabular-nums text-slate-900 dark:text-white">{reponses}</dd>
        </div>
        {enActivite ? (
          <div className="px-4 py-2.5">
            <dt className="text-xs text-slate-500">À traiter</dt>
            <dd className={`text-xl font-bold tabular-nums ${aTraiter ? "text-orange-700" : "text-slate-900 dark:text-white"}`}>{aTraiter}</dd>
          </div>
        ) : (
          <div className="px-4 py-2.5">
            <dt className="text-xs text-slate-500">Modifié le</dt>
            <dd className="pt-1 font-semibold text-slate-800 dark:text-slate-200">{dateCourte(form.updated_at)}</dd>
          </div>
        )}
      </dl>

      {/* Les réponses d'un formulaire en activité ne comptent qu'une fois
          traitées : le rappel reste en vue tant qu'il en attend. */}
      {enActivite && aTraiter > 0 && (
        <button
          type="button"
          onClick={() => onTraiter(form)}
          className="flex items-center justify-between gap-2 border-t border-orange-200 bg-orange-50 px-4 py-2.5 text-left text-sm font-bold text-orange-800 hover:bg-orange-100 dark:border-orange-900 dark:bg-orange-950 dark:text-orange-200"
        >
          <span className="inline-flex items-center gap-2"><ListChecks className="h-4 w-4" aria-hidden="true" /> Traiter la liste</span>
          <span className="tabular-nums">{aTraiter} réponse{aTraiter > 1 ? "s" : ""}</span>
        </button>
      )}

      <div className="flex items-center gap-1.5 border-t border-slate-200 p-3 dark:border-slate-700">
        <button type="button" className="btn-primary flex-1 py-2 text-sm" onClick={() => onEdit(form.id)}>
          <Pencil className="h-4 w-4" aria-hidden="true" /> Modifier
        </button>
        <button type="button" className="icon-btn" onClick={() => onQr(form)} title="QR code" aria-label="QR code">
          <QrCode className="h-4 w-4" aria-hidden="true" />
        </button>
        <button type="button" className="icon-btn" onClick={() => onCopyLink(form.slug)} title="Copier le lien public" aria-label="Copier le lien public">
          <Link2 className="h-4 w-4" aria-hidden="true" />
        </button>
        {enLigne && (
          <a href={`${window.location.origin}/f/${form.slug}`} target="_blank" rel="noopener noreferrer" className="icon-btn" title="Ouvrir le formulaire" aria-label="Ouvrir le formulaire">
            <ExternalLink className="h-4 w-4" aria-hidden="true" />
          </a>
        )}
        <button type="button" className="icon-btn" onClick={() => onDuplicate(form.id)} title="Dupliquer" aria-label="Dupliquer">
          <Copy className="h-4 w-4" aria-hidden="true" />
        </button>
        <button type="button" className="icon-btn icon-btn-danger" onClick={() => onDelete(form)} title="Supprimer" aria-label="Supprimer">
          <Trash2 className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </article>
  );
}

/* ══════════════════════════════════════════
   La liste des formulaires
══════════════════════════════════════════ */
export default function Formulaires() {
  const toast = useToast();
  const confirm = useConfirm();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const querySearch = searchParams.get("q") || "";

  const [forms, setForms] = useState([]);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  /* Les fenêtres : QR code, mise en activité, traitement de la liste. */
  const [qrDe, setQrDe] = useState(null);
  const [activiteDe, setActiviteDe] = useState(null);
  const [traiterDe, setTraiterDe] = useState(null);

  const fetchForms = async () => {
    setLoading(true);
    setError("");
    try {
      const res = await api.get("/forms");
      setForms(res.data || []);
    } catch {
      setError("Les formulaires n'ont pas pu être chargés.");
      setForms([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchForms(); }, []);
  useEffect(() => { setSearch(querySearch); }, [querySearch]);
  useEffect(() => {
    if (searchParams.get("action") === "new") navigate("/formulaires/new", { replace: true });
  }, [searchParams, navigate]);

  const stats = useMemo(() => ({
    total: forms.length,
    active: forms.filter((f) => f.status === "active").length,
    responses: forms.reduce((s, f) => s + Number(f.submissions_count || 0), 0),
    /* Seules comptent celles des formulaires en activité : les autres ne
       sont pas destinées à une liste. */
    aTraiter: forms.reduce((s, f) => s + (f.activity_id ? Number(f.a_traiter || 0) : 0), 0),
  }), [forms]);

  const filteredForms = useMemo(() => {
    const q = search.trim().toLowerCase();
    return forms.filter((f) => {
      if (statusFilter === "active" && f.status !== "active") return false;
      if (statusFilter === "draft" && f.status !== "draft") return false;
      if (!q) return true;
      return String(f.title || "").toLowerCase().includes(q) || String(f.slug || "").toLowerCase().includes(q);
    });
  }, [forms, search, statusFilter]);

  const handleDelete = async (form) => {
    const n = Number(form.submissions_count || 0);
    const ok = await confirm({
      title: `Supprimer « ${form.title} » ?`,
      body: n ? `Ses ${n} réponse${n > 1 ? "s" : ""} seront supprimées avec lui.` : "Il n'a reçu aucune réponse.",
      destructive: true,
    });
    if (!ok) return;
    try { await api.delete(`/forms/${form.id}`); await fetchForms(); toast.success("Formulaire supprimé."); }
    catch { toast.error("La suppression du formulaire a échoué."); }
  };

  const handleCopyPublicLink = async (slug) => {
    const link = `${window.location.origin}/f/${slug}`;
    try { await navigator.clipboard.writeText(link); toast.success("Lien copié."); }
    catch { toast.info(link, { title: "Copie impossible — voici le lien" }); }
  };

  const handleToggleStatus = async (form) => {
    const newStatus = form.status === "active" ? "draft" : "active";
    try {
      await api.patch(`/forms/${form.id}/status`, { status: newStatus });
      setForms((prev) => prev.map((f) => (f.id === form.id ? { ...f, status: newStatus } : f)));
      toast.success(newStatus === "active" ? "Formulaire en ligne." : "Formulaire repassé en brouillon.");
    } catch { toast.error("Le changement de statut a échoué."); }
  };

  const handleDuplicate = async (id) => {
    try { await api.post(`/forms/${id}/duplicate`); await fetchForms(); toast.success("Copie créée, en brouillon."); }
    catch { toast.error("La duplication du formulaire a échoué."); }
  };

  return (
    <AdminPinGate>
      <div className="space-y-6">
        <PageHeader
          eyebrow="Gestion"
          title="Formulaires"
          subtitle="Inscriptions, enquêtes, retours d'expérience : vos formulaires et leurs réponses."
          actions={
            <button type="button" className="btn-primary" onClick={() => navigate("/formulaires/new")}>
              <Plus className="h-4 w-4" aria-hidden="true" /> Nouveau formulaire
            </button>
          }
        />

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <StatTile label="Formulaires" value={stats.total} icon={FileText} />
          <StatTile label="En ligne" value={stats.active} icon={Radio} hint={stats.total - stats.active ? `${stats.total - stats.active} en brouillon` : undefined} />
          <StatTile label="Réponses reçues" value={stats.responses} icon={Users} hint={stats.aTraiter ? `${stats.aTraiter} à traiter pour une activité` : undefined} />
        </div>

        <section className="bande-outils flex flex-col gap-3 sm:flex-row sm:items-center">
          <label className="relative block flex-1">
            <span className="sr-only">Rechercher un formulaire</span>
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" aria-hidden="true" />
            <input
              type="search"
              className="input pl-9"
              placeholder="Rechercher par titre ou adresse…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
          <div className="segment self-start sm:self-auto" role="group" aria-label="Filtrer par statut">
            {[
              { id: "all", label: "Tous", count: stats.total },
              { id: "active", label: "En ligne", count: stats.active },
              { id: "draft", label: "Brouillons", count: stats.total - stats.active },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setStatusFilter(f.id)}
                className={`segment-bouton ${statusFilter === f.id ? "segment-bouton-actif" : ""}`}
              >
                {f.label}
                <span className="tabular-nums opacity-70">{f.count}</span>
              </button>
            ))}
          </div>
        </section>

        {error && (
          <div className="border-l-4 border-red-700 bg-red-50 px-4 py-3 text-sm font-semibold text-red-800">{error}</div>
        )}

        {loading ? (
          <div className="border border-slate-300 bg-white p-6 text-center text-sm text-slate-500 dark:border-slate-700 dark:bg-slate-900">Chargement…</div>
        ) : filteredForms.length === 0 ? (
          <div className="border-2 border-dashed border-slate-300 px-6 py-12 text-center dark:border-slate-700">
            <Inbox className="mx-auto mb-3 h-10 w-10 text-slate-300" aria-hidden="true" />
            <p className="font-bold text-slate-800 dark:text-slate-100">{search || statusFilter !== "all" ? "Aucun formulaire ne correspond." : "Aucun formulaire pour l'instant."}</p>
            <p className="mb-4 mt-1 text-sm text-slate-500">
              {search ? "Essayez un autre mot." : "Un formulaire se construit en pages et en sections, avec des questions qui s'affichent selon les réponses."}
            </p>
            {!search && statusFilter === "all" && (
              <button type="button" className="btn-primary mx-auto" onClick={() => navigate("/formulaires/new")}>
                <Plus className="h-4 w-4" aria-hidden="true" /> Créer un formulaire
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {filteredForms.map((form) => (
              <CarteFormulaire
                key={form.id}
                form={form}
                onEdit={(fid) => navigate(`/formulaires/${fid}/edit`)}
                onDelete={handleDelete}
                onCopyLink={handleCopyPublicLink}
                onToggleStatus={handleToggleStatus}
                onDuplicate={handleDuplicate}
                onQr={setQrDe}
                onActivite={setActiviteDe}
                onTraiter={setTraiterDe}
              />
            ))}
          </div>
        )}
      </div>

      {qrDe && <FenetreQrFormulaire form={qrDe} activite={activiteDuFormulaire(qrDe)} onClose={() => setQrDe(null)} />}
      {activiteDe && (
        <MiseEnActivite
          form={activiteDe}
          activite={activiteDuFormulaire(activiteDe)}
          onClose={() => setActiviteDe(null)}
          onLie={() => { setActiviteDe(null); fetchForms(); }}
        />
      )}
      {traiterDe && (
        <TraiterListe
          formId={traiterDe.id}
          onClose={() => setTraiterDe(null)}
          onTraite={() => fetchForms()}
          onMettreEnActivite={() => { setActiviteDe(traiterDe); setTraiterDe(null); }}
        />
      )}
    </AdminPinGate>
  );
}
