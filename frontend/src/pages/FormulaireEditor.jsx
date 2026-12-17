import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft, Eye, Save, Plus, Heading2, Layers, ArrowUp, ArrowDown, Copy, Trash2,
  Lock, Flag, CornerDownRight, Hammer, Palette, Settings, BarChart3, BookOpen,
  MousePointerClick, AlertCircle, FileText, QrCode, CalendarCheck, ListChecks,
} from "lucide-react";
import api from "../api";
import FormBrandingPanel from "./formulaires/FormBrandingPanel";
import FormSettingsPanel from "./formulaires/FormSettingsPanel";
import FormSubmissionsPanel from "./formulaires/FormSubmissionsPanel";
import FenetreQrFormulaire from "./formulaires/FenetreQrFormulaire";
import MiseEnActivite from "./formulaires/MiseEnActivite";
import TraiterListe from "./formulaires/TraiterListe";
import { PanneauQuestion, PanneauSection, PanneauPage, PanneauPresentation } from "./formulaires/Panneaux";
import { useToast, useConfirm } from "../components/ui";
import { FORM_EDITOR_DRAFT_KEY, FIELD_TYPES, typeDeChamp, TYPES_A_OPTIONS } from "./formulaires/constants";
import {
  defaultSettings, isoToLocalDateTime, localDateTimeToIso, createField, createEditor, migrateField,
} from "./formulaires/helpers";
import {
  FIN, numeroDePage, numerosDePage, sectionsDeLaPage, questionsAvant, estSection,
  ajouterQuestion, ajouterSection, dupliquer, deplacerQuestion, deplacerSection, supprimerSection,
  deplacerVers, deplacerSectionVersPage, infoDePage, majInfoDePage, ajouterPage, supprimerPage,
  normaliserPages, renommerCle, resumeCondition, resumeSauts, erreursDeStructure,
} from "./formulaires/structure";

const ONGLETS = [
  { id: "construction", label: "Construction", Icon: Hammer },
  { id: "apparence", label: "Apparence", Icon: Palette },
  { id: "settings", label: "Paramètres", Icon: Settings },
  { id: "reponses", label: "Réponses", Icon: BarChart3 },
];

/* La limite d'un envoi au serveur (backend/index.js, JSON_BODY_LIMIT), avec
   une marge pour l'enveloppe de la requête. */
const LIMITE_ENVOI = 1000 * 1024;

function messageTropLourd(poids) {
  const ko = poids ? ` (${Math.round(poids / 1024)} Ko pour ${Math.round(LIMITE_ENVOI / 1024)} Ko permis)` : "";
  return `Le formulaire est trop lourd pour être enregistré${ko} : rien n'a été enregistré, l'ancienne version reste en place. Allégez l'image du formulaire ou le logo (une image plus petite), puis enregistrez de nouveau.`;
}

function useGrandEcran() {
  const requete = "(min-width: 1024px)";
  const [grand, setGrand] = useState(() => typeof window !== "undefined" && window.matchMedia(requete).matches);
  useEffect(() => {
    const m = window.matchMedia(requete);
    const suivre = () => setGrand(m.matches);
    m.addEventListener("change", suivre);
    return () => m.removeEventListener("change", suivre);
  }, []);
  return grand;
}

/* ===== Ajouter une question : la grille des types ===== */
function AjoutQuestion({ onAjouter, libelle = "Question", compact = false }) {
  const [ouvert, setOuvert] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!ouvert) return undefined;
    const fermer = (e) => { if (ref.current && !ref.current.contains(e.target)) setOuvert(false); };
    document.addEventListener("mousedown", fermer);
    return () => document.removeEventListener("mousedown", fermer);
  }, [ouvert]);
  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOuvert((v) => !v)}
        aria-expanded={ouvert}
        className={compact
          ? "inline-flex items-center gap-1.5 px-2 py-1 text-sm font-bold text-orange-700 hover:bg-orange-50 dark:text-orange-400 dark:hover:bg-slate-800"
          : "btn-secondary px-3 py-2 text-sm"}
      >
        <Plus className="h-4 w-4" aria-hidden="true" /> {libelle}
      </button>
      {ouvert && (
        <div className="absolute left-0 top-full z-30 mt-1 grid w-[19rem] grid-cols-2 gap-1 border-2 border-black bg-white p-1.5 shadow-xl dark:border-slate-500 dark:bg-slate-900">
          {FIELD_TYPES.map((t) => (
            <button
              key={t.value}
              type="button"
              onClick={() => { onAjouter(t.value); setOuvert(false); }}
              className="flex items-center gap-2 px-2 py-2 text-left text-xs font-semibold text-slate-800 hover:bg-black hover:text-white dark:text-slate-200"
            >
              <t.Icon className="h-4 w-4 shrink-0 text-orange-600" aria-hidden="true" />
              {t.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function BoutonIcone({ titre, onClick, disabled, danger, sombre, children }) {
  return (
    <button
      type="button"
      title={titre}
      aria-label={titre}
      disabled={disabled}
      onClick={(e) => { e.stopPropagation(); onClick(); }}
      className={`icon-btn h-7 w-7 disabled:pointer-events-none disabled:opacity-25 ${danger ? "icon-btn-danger" : ""} ${
        sombre ? "!border-slate-500 !text-white hover:!border-orange-500 hover:!bg-orange-500 hover:!text-black" : ""
      }`}
    >
      {children}
    </button>
  );
}

function Pastille({ Icon, children, ton = "neutre" }) {
  const tons = {
    neutre: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
    condition: "bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300",
    saut: "bg-orange-50 text-orange-800 dark:bg-orange-950/40 dark:text-orange-300",
  };
  return (
    <span className={`inline-flex max-w-full items-center gap-1 px-1.5 py-0.5 text-[11px] font-semibold ${tons[ton]}`}>
      <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
      <span className="truncate">{children}</span>
    </span>
  );
}

/* ===== Une question, dans le canevas ===== */
function CarteQuestion({ champ, numero, champs, choisie, premiere, derniere, onChoisir, onMonter, onDescendre, onDupliquer, onSupprimer }) {
  const type = typeDeChamp(champ.type);
  const condition = resumeCondition(champ.show_if, champs);
  const sauts = resumeSauts(champ);
  const finAtteinte = (champ.jump_rules || []).some((r) => r.page === FIN);
  const options = TYPES_A_OPTIONS.includes(champ.type) ? (champ.options || []).filter(Boolean) : [];
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onChoisir}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onChoisir(); } }}
      className={`group relative flex items-start gap-3 border bg-white px-3 py-2.5 text-left transition-colors dark:bg-slate-900 ${
        choisie
          ? "border-black shadow-[inset_4px_0_0_#FF7900] dark:border-white"
          : "border-slate-300 hover:border-slate-500 dark:border-slate-700"
      }`}
    >
      <span className="mt-0.5 w-5 shrink-0 text-right text-xs font-bold tabular-nums text-slate-400">{numero}</span>
      <type.Icon className="mt-0.5 h-4 w-4 shrink-0 text-orange-600" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-bold leading-snug text-slate-900 dark:text-slate-100">
          {champ.label || <span className="italic text-slate-400">Sans intitulé</span>}
          {champ.required && <span className="ml-0.5 text-orange-600" title="Obligatoire">*</span>}
        </p>
        <p className="mt-0.5 truncate text-xs text-slate-500">
          {type.label}
          {options.length > 0 && ` · ${options.slice(0, 4).join(" · ")}${options.length > 4 ? " …" : ""}`}
        </p>
        {(condition || sauts) && (
          <div className="mt-1.5 flex flex-wrap gap-1">
            {condition && <Pastille Icon={Lock} ton="condition">Si {condition}</Pastille>}
            {sauts && <Pastille Icon={finAtteinte ? Flag : CornerDownRight} ton="saut">{sauts}</Pastille>}
          </div>
        )}
      </div>
      <div className={`flex shrink-0 items-center gap-1 ${choisie ? "" : "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100"}`}>
        <BoutonIcone titre="Monter" onClick={onMonter} disabled={premiere}><ArrowUp className="h-3.5 w-3.5" /></BoutonIcone>
        <BoutonIcone titre="Descendre" onClick={onDescendre} disabled={derniere}><ArrowDown className="h-3.5 w-3.5" /></BoutonIcone>
        <BoutonIcone titre="Dupliquer" onClick={onDupliquer}><Copy className="h-3.5 w-3.5" /></BoutonIcone>
        <BoutonIcone titre="Supprimer" onClick={onSupprimer} danger><Trash2 className="h-3.5 w-3.5" /></BoutonIcone>
      </div>
    </div>
  );
}

/* ══════════════════════════════════════════
   L'éditeur
══════════════════════════════════════════ */
export default function FormulaireEditor() {
  const toast = useToast();
  const confirm = useConfirm();
  const { id } = useParams();
  const navigate = useNavigate();
  const isNew = !id || id === "new";
  const grandEcran = useGrandEcran();

  const [loading, setLoading] = useState(!isNew);
  const [saving, setSaving] = useState(false);
  const [onglet, setOnglet] = useState("construction");
  /* Le formulaire mis en activité : son activité, ses réponses en attente de
     traitement, et la fenêtre ouverte (« qr », « activite », « traiter »).
     Hors de l'état de l'éditeur : ce ne sont pas des modifications à
     enregistrer. */
  const [activite, setActivite] = useState(null);
  const [aTraiter, setATraiter] = useState(0);
  const [fenetre, setFenetre] = useState(null);
  const [submissions, setSubmissions] = useState([]);
  const [submissionsLoading, setSubmissionsLoading] = useState(false);
  const [exportingFormat, setExportingFormat] = useState("");
  const [notice, setNotice] = useState("");
  const [erreurs, setErreurs] = useState([]);
  const [brouillonLe, setBrouillonLe] = useState("");
  const [editor, setEditor] = useState(createEditor());
  /* L'état tel qu'il est enregistré sur le serveur. Tant que l'éditeur en
     diffère, rien n'est enregistré : on le dit, et l'on retient la personne
     qui s'en va. Sans cela, une image changée puis abandonnée sans clic sur
     « Enregistrer » revenait à l'ancienne à la réouverture, sans un mot. */
  const base = useRef(null);
  const [enregistreLe, setEnregistreLe] = useState(null);
  const [pageActive, setPageActive] = useState(1);
  /* Ce qu'on modifie dans le panneau de droite : l'accueil, une page, ou un
     élément du formulaire (question ou titre de section). */
  const [selection, setSelection] = useState(null);

  const champs = editor.fields;
  const pages = useMemo(() => numerosDePage(champs), [champs]);
  const page = pages.includes(pageActive) ? pageActive : pages[0];
  const sections = useMemo(() => sectionsDeLaPage(champs, page), [champs, page]);
  const nbQuestions = champs.filter((c) => !estSection(c)).length;
  const modifie = Boolean(editor.id) && base.current !== null && editor !== base.current;

  /* Fermer l'onglet ou recharger avec des changements non enregistrés : le
     navigateur demande confirmation. */
  useEffect(() => {
    if (!modifie) return undefined;
    const retenir = (e) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", retenir);
    return () => window.removeEventListener("beforeunload", retenir);
  }, [modifie]);

  /* Une image lâchée à côté de la zone prévue : le navigateur l'ouvrait à la
     place de l'éditeur, et les changements en cours étaient perdus. */
  useEffect(() => {
    const bloquer = (e) => { if (e.dataTransfer?.types?.includes("Files")) e.preventDefault(); };
    window.addEventListener("dragover", bloquer);
    window.addEventListener("drop", bloquer);
    return () => {
      window.removeEventListener("dragover", bloquer);
      window.removeEventListener("drop", bloquer);
    };
  }, []);

  const quitter = async () => {
    if (modifie) {
      const ok = await confirm({
        title: "Quitter sans enregistrer ?",
        body: "Vos derniers changements (images, questions, réglages) ne sont pas enregistrés : le formulaire garderait sa version précédente.",
        destructive: true,
      });
      if (!ok) return;
    }
    navigate("/formulaires");
  };

  /* Le numéro de chaque question dans l'ordre de lecture du formulaire. */
  const numeros = useMemo(() => {
    const m = new Map();
    let n = 0;
    for (const p of pages) for (const c of champs) if (numeroDePage(c) === p && !estSection(c)) m.set(c._id, (n += 1));
    return m;
  }, [champs, pages]);

  /* ── Chargement ── */
  useEffect(() => {
    if (!isNew) {
      setLoading(true);
      api.get(`/forms/${id}`)
        .then((res) => {
          const form = res.data;
          const fields = Array.isArray(form.fields) && form.fields.length
            ? form.fields.map((f, i) => migrateField(f, i))
            : [createField("text", 1)];
          const charge = {
            id: form.id,
            title: form.title || "",
            description: form.description || "",
            status: form.status || "draft",
            slug: form.slug || "",
            fields,
            settings: {
              ...defaultSettings(),
              ...(form.settings || {}),
              open_at: isoToLocalDateTime(form?.settings?.open_at),
              close_at: isoToLocalDateTime(form?.settings?.close_at),
            },
            submissions_count: Number(form.submissions_count || 0),
          };
          base.current = charge;
          setEditor(charge);
          setActivite(form.activite || null);
          setATraiter(Number(form.a_traiter || 0));
          setEnregistreLe(null);
          setSubmissions([]);
          const premiere = fields.find((f) => !estSection(f));
          setPageActive(premiere ? numeroDePage(premiere) : 1);
          setSelection(premiere && window.matchMedia("(min-width: 1024px)").matches ? { type: "champ", id: premiere._id } : null);
        })
        .catch(() => setNotice("Le formulaire n'a pas pu être chargé."))
        .finally(() => setLoading(false));
      return;
    }

    let suivant = createEditor();
    let restaure = false;
    let le = "";
    try {
      const brut = localStorage.getItem(FORM_EDITOR_DRAFT_KEY);
      if (brut) {
        const lu = JSON.parse(brut);
        if (lu?.editor && Array.isArray(lu.editor.fields)) {
          suivant = {
            ...createEditor(),
            ...lu.editor,
            id: null,
            slug: "",
            submissions_count: 0,
            settings: { ...defaultSettings(), ...(lu.editor.settings || {}) },
            fields: lu.editor.fields.length ? lu.editor.fields.map((f, i) => migrateField(f, i)) : [createField("text", 1)],
          };
          restaure = true;
          le = String(lu?.savedAt || "");
        }
      }
    } catch { /* brouillon illisible : on repart de zéro */ }
    setEditor(suivant);
    setPageActive(1);
    setSelection(window.matchMedia("(min-width: 1024px)").matches && suivant.fields[0] ? { type: "champ", id: suivant.fields[0]._id } : null);
    setNotice(restaure ? "Votre brouillon a été restauré." : "");
    setBrouillonLe(le);
  }, [id, isNew]);

  /* ── Brouillon local d'un nouveau formulaire ── */
  useEffect(() => {
    if (!isNew || editor.id) return undefined;
    const t = setTimeout(() => {
      try {
        const le = new Date().toISOString();
        localStorage.setItem(FORM_EDITOR_DRAFT_KEY, JSON.stringify({ editor, savedAt: le }));
        setBrouillonLe(le);
      } catch { /* stockage plein ou bloqué */ }
    }, 700);
    return () => clearTimeout(t);
  }, [editor, isNew]);

  /* ── Modifier la structure : chaque changement passe par ici, et les
     pages restent numérotées sans trou. ── */
  const appliquer = (fabrique) => {
    setEditor((prec) => {
      const resultat = fabrique(prec);
      const normal = normaliserPages(resultat.fields ?? prec.fields, resultat.settings ?? prec.settings);
      return { ...prec, ...resultat, fields: normal.champs, settings: normal.settings };
    });
  };
  const majChamp = (cid, patch) =>
    appliquer((e) => ({ fields: e.fields.map((c) => (c._id === cid ? { ...c, ...patch } : c)) }));
  const majSettings = (patch) => setEditor((e) => ({ ...e, settings: { ...e.settings, ...patch } }));

  const choisir = (sel) => setSelection(sel);
  const choisirChamp = (champ) => { setPageActive(numeroDePage(champ)); choisir({ type: "champ", id: champ._id }); };

  const nouvelleQuestion = (type, enteteId = null) => {
    const { champs: suite, nouveau } = ajouterQuestion(champs, type, page, enteteId);
    appliquer(() => ({ fields: suite }));
    choisir({ type: "champ", id: nouveau._id });
  };
  const nouvelleSection = () => {
    const { champs: suite, nouveau } = ajouterSection(champs, page);
    appliquer(() => ({ fields: suite }));
    choisir({ type: "champ", id: nouveau._id });
  };
  const nouvellePage = () => {
    const { champs: suite, page: numero, nouveau } = ajouterPage(champs);
    appliquer(() => ({ fields: suite }));
    setPageActive(numero);
    choisir({ type: "champ", id: nouveau._id });
  };
  const dupliquerChamp = (cid) => {
    const { champs: suite, nouveau } = dupliquer(champs, cid);
    appliquer(() => ({ fields: suite }));
    if (nouveau) choisir({ type: "champ", id: nouveau._id });
  };
  const supprimerQuestion = async (champ) => {
    if (nbQuestions <= 1) { toast.error("Un formulaire garde au moins une question."); return; }
    const utilisee = champs.some((c) => c.show_if?.rules?.some((r) => r.key === champ.key))
      || (editor.settings?.pages || []).some((p) => p.show_if?.rules?.some((r) => r.key === champ.key));
    if (utilisee) {
      const ok = await confirm({
        title: "Supprimer cette question ?",
        body: "Des conditions d'accès s'appuient sur elle : elles ne pourront plus s'ouvrir tant que vous ne les aurez pas corrigées.",
        destructive: true,
      });
      if (!ok) return;
    }
    appliquer((e) => ({ fields: e.fields.filter((c) => c._id !== champ._id) }));
    if (selection?.id === champ._id) setSelection(null);
  };
  const retirerSection = async (section, avecQuestions) => {
    const nb = sectionsDeLaPage(champs, numeroDePage(section)).find((s) => s.entete?._id === section._id)?.questions.length || 0;
    if (avecQuestions && nb) {
      const ok = await confirm({
        title: `Supprimer « ${section.label || "la section"} » et ses ${nb} question${nb > 1 ? "s" : ""} ?`,
        body: "Les réponses déjà reçues restent dans l'export, mais ces questions ne seront plus posées.",
        destructive: true,
      });
      if (!ok) return;
      if (nb >= nbQuestions) { toast.error("Un formulaire garde au moins une question."); return; }
    }
    appliquer((e) => ({ fields: supprimerSection(e.fields, section._id, avecQuestions) }));
    setSelection(null);
  };
  const retirerPage = async (numero) => {
    const ok = await confirm({
      title: `Supprimer la page ${numero} ?`,
      body: "Ses questions ne sont pas supprimées : elles rejoignent la page voisine.",
      destructive: true,
    });
    if (!ok) return;
    appliquer((e) => {
      const r = supprimerPage(e.fields, e.settings, numero);
      return { fields: r.champs, settings: r.settings };
    });
    setPageActive(Math.max(1, numero - 1));
    setSelection(null);
  };

  /* ── Onglets ── */
  const changerOnglet = async (suivant) => {
    setOnglet(suivant);
    if (suivant === "reponses" && editor.id && !submissions.length) {
      setSubmissionsLoading(true);
      try {
        const res = await api.get(`/forms/${editor.id}/submissions`);
        setSubmissions(res.data || []);
      } catch { /* l'onglet affiche une liste vide */ } finally { setSubmissionsLoading(false); }
    }
  };

  const exporter = async (format) => {
    if (!editor.id) return;
    setExportingFormat(format);
    try {
      const res = await api.get(`/forms/${editor.id}/submissions/export.${format}`, { responseType: "blob" });
      const blob = new Blob([res.data], {
        type: format === "xlsx" ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" : "text/csv;charset=utf-8",
      });
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${editor.slug || `form-${editor.id}`}-reponses.${format}`;
      document.body.appendChild(a); a.click(); a.remove();
      window.URL.revokeObjectURL(url);
    } catch { toast.error("L'export a échoué."); } finally { setExportingFormat(""); }
  };

  const supprimerReponse = async (sid) => {
    try {
      await api.delete(`/forms/${editor.id}/submissions/${sid}`);
      setSubmissions((prec) => prec.filter((s) => s.id !== sid));
      setEditor((prec) => {
        const suivant = { ...prec, submissions_count: Math.max(0, (prec.submissions_count || 0) - 1) };
        if (base.current === prec) base.current = suivant;
        return suivant;
      });
    } catch { toast.error("La suppression de la réponse a échoué."); }
  };

  /* ── Enregistrer ── */
  const enregistrer = async (e) => {
    e.preventDefault();
    const liste = [];
    if (!editor.title.trim()) liste.push({ message: "Donnez un titre au formulaire." });
    liste.push(...erreursDeStructure(champs, editor.settings));
    const ouverture = localDateTimeToIso(editor.settings?.open_at);
    const fermeture = localDateTimeToIso(editor.settings?.close_at);
    if (ouverture && fermeture && Date.parse(ouverture) >= Date.parse(fermeture)) {
      liste.push({ message: "La date de fermeture doit venir après l'ouverture." });
    }
    if (liste.length) {
      setErreurs(liste);
      setOnglet("construction");
      const premiere = liste.find((x) => x.cible);
      if (premiere) allerA(premiere.cible);
      return;
    }

    setErreurs([]);
    setNotice("");
    setSaving(true);
    try {
      const payload = {
        title: editor.title,
        description: editor.description,
        status: editor.status,
        settings: {
          ...defaultSettings(),
          ...(editor.settings || {}),
          open_at: ouverture,
          close_at: fermeture,
        },
        fields: champs.map((f) => ({
          ...f,
          page: numeroDePage(f),
          options: Array.isArray(f.options) ? f.options.filter(Boolean) : [],
          show_if: f.show_if?.rules?.length ? f.show_if : null,
          jump_rules: Array.isArray(f.jump_rules) ? f.jump_rules : [],
        })),
      };
      /* Le serveur refuse un envoi de plus d'un mégaoctet. Les images sont
         rangées dans le formulaire lui-même : on prévient avant d'envoyer,
         plutôt que de laisser l'ancienne version en place sans dire
         pourquoi. */
      const poids = new Blob([JSON.stringify(payload)]).size;
      if (poids > LIMITE_ENVOI) {
        setErreurs([{ message: messageTropLourd(poids) }]);
        setOnglet("apparence");
        return;
      }
      if (editor.id) {
        const res = await api.put(`/forms/${editor.id}`, payload);
        setEditor((prec) => {
          const suivant = { ...prec, slug: res.data?.slug || prec.slug };
          base.current = suivant;
          return suivant;
        });
        setEnregistreLe(new Date());
        toast.success("Formulaire enregistré.");
      } else {
        const res = await api.post("/forms", payload);
        try { localStorage.removeItem(FORM_EDITOR_DRAFT_KEY); } catch { /* rien */ }
        toast.success("Formulaire créé.");
        navigate(res.data?.id ? `/formulaires/${res.data.id}/edit` : "/formulaires", { replace: true });
      }
    } catch (err) {
      if (err?.response?.status === 413) {
        setErreurs([{ message: messageTropLourd() }]);
        setOnglet("apparence");
      } else {
        toast.error(err?.response?.data?.error || "L'enregistrement du formulaire a échoué : vos modifications ne sont pas enregistrées.");
      }
    } finally { setSaving(false); }
  };

  const allerA = (cible) => {
    setOnglet("construction");
    if (cible.page) setPageActive(cible.page);
    setSelection(cible.id ? { type: "champ", id: cible.id } : { type: "page", page: cible.page });
  };

  /* ── Le panneau de droite ── */
  const selectionne = selection?.type === "champ" ? champs.find((c) => c._id === selection.id) : null;
  let panneau = null;
  const fermer = grandEcran ? null : () => setSelection(null);
  if (selection?.type === "presentation") {
    panneau = (
      <PanneauPresentation
        Icon={BookOpen}
        editor={editor}
        onDescription={(description) => setEditor((e) => ({ ...e, description }))}
        onSettings={majSettings}
        onFermer={fermer}
      />
    );
  } else if (selection?.type === "page") {
    const numero = pages.includes(selection.page) ? selection.page : page;
    panneau = (
      <PanneauPage
        Icon={Layers}
        info={infoDePage(editor.settings, numero)}
        premiere={numero === pages[0]}
        nbPages={pages.length}
        questionsAvant={questionsAvant(champs, { page: numero })}
        onUpdate={(patch) => setEditor((e) => ({ ...e, settings: majInfoDePage(e.settings, numero, patch) }))}
        onSupprimer={() => retirerPage(numero)}
        onFermer={fermer}
      />
    );
  } else if (selectionne && estSection(selectionne)) {
    const sectionsPage = sectionsDeLaPage(champs, numeroDePage(selectionne)).filter((s) => s.entete);
    const position = sectionsPage.findIndex((s) => s.entete._id === selectionne._id);
    panneau = (
      <PanneauSection
        section={selectionne}
        nbQuestions={sectionsPage[position]?.questions.length || 0}
        pages={pages}
        questionsAvant={questionsAvant(champs, { id: selectionne._id })}
        peutMonter={position > 0}
        peutDescendre={position >= 0 && position < sectionsPage.length - 1}
        onUpdate={(patch) => majChamp(selectionne._id, patch)}
        onMonter={() => appliquer((e) => ({ fields: deplacerSection(e.fields, selectionne._id, -1) }))}
        onDescendre={() => appliquer((e) => ({ fields: deplacerSection(e.fields, selectionne._id, 1) }))}
        onDeplacerPage={(p) => { appliquer((e) => ({ fields: deplacerSectionVersPage(e.fields, selectionne._id, p) })); setPageActive(p); }}
        onSupprimer={(avec) => retirerSection(selectionne, avec)}
        onFermer={fermer}
      />
    );
  } else if (selectionne) {
    panneau = (
      <PanneauQuestion
        key={selectionne._id}
        champ={selectionne}
        champs={champs}
        pages={pages}
        questionsAvant={questionsAvant(champs, { id: selectionne._id })}
        onUpdate={(patch) => majChamp(selectionne._id, patch)}
        onRemove={() => supprimerQuestion(selectionne)}
        onDuplicate={() => dupliquerChamp(selectionne._id)}
        onCleChange={(ancienne, nouvelle) => {
          if (champs.some((c) => c.key === nouvelle && c._id !== selectionne._id)) {
            toast.error(`La clé « ${nouvelle} » est déjà prise.`);
            return;
          }
          appliquer((e) => {
            const r = renommerCle(e.fields, e.settings, ancienne, nouvelle);
            return { fields: r.champs.map((c) => (c._id === selectionne._id ? { ...c, key: nouvelle } : c)), settings: r.settings };
          });
        }}
        onDeplacer={(p, enteteId) => { appliquer((e) => ({ fields: deplacerVers(e.fields, selectionne._id, p, enteteId) })); setPageActive(p); }}
        onFermer={fermer}
      />
    );
  }

  if (loading) {
    return <div className="flex min-h-[60vh] items-center justify-center text-slate-500">Chargement du formulaire…</div>;
  }

  const infoPage = infoDePage(editor.settings, page);
  const conditionPage = page !== pages[0] ? resumeCondition(infoPage.show_if, champs) : "";
  const pageChoisie = selection?.type === "page" && (selection.page === page);

  /* Le canevas de la page ouverte : son en-tête, puis ses sections. */
  const canevas = (
    <div className="space-y-4">
      <div
        role="button"
        tabIndex={0}
        onClick={() => choisir({ type: "page", page })}
        onKeyDown={(e) => { if (e.key === "Enter") choisir({ type: "page", page }); }}
        className={`cursor-pointer border-l-[6px] bg-white px-4 py-3 transition-colors dark:bg-slate-900 ${
          pageChoisie ? "border-black outline outline-1 outline-black dark:border-white" : "border-orange-500 hover:bg-orange-50/40 dark:hover:bg-slate-800"
        }`}
      >
        <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Page {page} sur {pages.length}</p>
        <h2 className="text-xl font-bold text-slate-900 dark:text-white">{infoPage.title || `Page ${page}`}</h2>
        {infoPage.description && <p className="mt-1 whitespace-pre-line text-sm text-slate-600 dark:text-slate-300">{infoPage.description}</p>}
        <div className="mt-2 flex flex-wrap gap-1">
          {conditionPage
            ? <Pastille Icon={Lock} ton="condition">Ouverte seulement si {conditionPage}</Pastille>
            : <span className="text-xs text-slate-500">{page === pages[0] ? "Première page" : "Ouverte à tous"} · cliquez pour modifier la page</span>}
        </div>
      </div>

      {sections.length === 0 && (
        <div className="border-2 border-dashed border-slate-300 p-8 text-center text-sm text-slate-500">Cette page est vide.</div>
      )}

      {sections.map((section) => {
        const titre = section.entete;
        const choisie = titre && selection?.id === titre._id;
        const conditionSection = titre ? resumeCondition(titre.show_if, champs) : "";
        const titrees = sections.filter((s) => s.entete);
        const rang = titre ? titrees.indexOf(section) : -1;
        const questionsDeLaPage = champs.filter((c) => numeroDePage(c) === page);
        return (
          <section key={titre?._id || "sans-titre"} className={titre ? "border border-slate-300 bg-slate-50/60 dark:border-slate-700 dark:bg-slate-900/40" : ""}>
            {titre && (
              <header
                role="button"
                tabIndex={0}
                onClick={() => choisirChamp(titre)}
                onKeyDown={(e) => { if (e.key === "Enter") choisirChamp(titre); }}
                className={`group flex cursor-pointer items-start gap-3 border-b-2 px-4 py-3 ${
                  choisie ? "border-orange-500 bg-black text-white" : "border-black bg-white hover:bg-slate-50 dark:border-slate-500 dark:bg-slate-900"
                }`}
              >
                <Heading2 className="mt-1 h-5 w-5 shrink-0 text-orange-500" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <p className={`text-[11px] font-bold uppercase tracking-wider ${choisie ? "text-orange-500" : "text-slate-500"}`}>Section</p>
                  <h3 className={`text-base font-bold ${choisie ? "text-white" : "text-slate-900 dark:text-white"}`}>{titre.label || "Sans titre"}</h3>
                  {titre.help_text && <p className={`mt-0.5 line-clamp-2 text-sm ${choisie ? "text-slate-300" : "text-slate-600 dark:text-slate-300"}`}>{titre.help_text}</p>}
                  {conditionSection && <div className="mt-1.5"><Pastille Icon={Lock} ton="condition">Proposée seulement si {conditionSection}</Pastille></div>}
                </div>
                <div className={`flex shrink-0 items-center gap-1 ${choisie ? "" : "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100"}`}>
                  <BoutonIcone sombre={choisie} titre="Monter la section" disabled={rang <= 0} onClick={() => appliquer((e) => ({ fields: deplacerSection(e.fields, titre._id, -1) }))}><ArrowUp className="h-3.5 w-3.5" /></BoutonIcone>
                  <BoutonIcone sombre={choisie} titre="Descendre la section" disabled={rang === titrees.length - 1} onClick={() => appliquer((e) => ({ fields: deplacerSection(e.fields, titre._id, 1) }))}><ArrowDown className="h-3.5 w-3.5" /></BoutonIcone>
                </div>
              </header>
            )}
            <div className={titre ? "space-y-2 p-3" : "space-y-2"}>
              {section.questions.map(({ champ }) => {
                const position = questionsDeLaPage.findIndex((c) => c._id === champ._id);
                return (
                  <CarteQuestion
                    key={champ._id}
                    champ={champ}
                    numero={numeros.get(champ._id)}
                    champs={champs}
                    choisie={selection?.id === champ._id}
                    premiere={position <= 0}
                    derniere={position === questionsDeLaPage.length - 1}
                    onChoisir={() => choisirChamp(champ)}
                    onMonter={() => appliquer((e) => ({ fields: deplacerQuestion(e.fields, champ._id, -1) }))}
                    onDescendre={() => appliquer((e) => ({ fields: deplacerQuestion(e.fields, champ._id, 1) }))}
                    onDupliquer={() => dupliquerChamp(champ._id)}
                    onSupprimer={() => supprimerQuestion(champ)}
                  />
                );
              })}
              {titre && !section.questions.length && (
                <p className="px-1 text-sm text-slate-500">Aucune question dans cette section pour l&apos;instant.</p>
              )}
              {titre && <AjoutQuestion compact libelle="Question dans cette section" onAjouter={(type) => nouvelleQuestion(type, titre._id)} />}
            </div>
          </section>
        );
      })}

      <div className="flex flex-wrap items-center gap-2 border-t-2 border-dashed border-slate-300 pt-4 dark:border-slate-700">
        {/* En bas de page : la question va dans la dernière section. */}
        <AjoutQuestion onAjouter={(type) => nouvelleQuestion(type, sections[sections.length - 1]?.entete?._id || null)} />
        <button type="button" onClick={nouvelleSection} className="btn-secondary px-3 py-2 text-sm">
          <Heading2 className="h-4 w-4" aria-hidden="true" /> Section
        </button>
        <button type="button" onClick={nouvellePage} className="btn-secondary px-3 py-2 text-sm">
          <Layers className="h-4 w-4" aria-hidden="true" /> Nouvelle page
        </button>
      </div>
    </div>
  );

  /* La liste des pages : à gauche sur grand écran, en bandeau au-dessus. */
  const listeDesPages = (
    <nav aria-label="Pages du formulaire" className="lg:space-y-1">
      <div className="flex gap-1 overflow-x-auto pb-1 lg:block lg:space-y-1 lg:overflow-visible lg:pb-0">
        <button
          type="button"
          onClick={() => choisir({ type: "presentation" })}
          className={`flex shrink-0 items-center gap-2 px-3 py-2 text-left text-sm font-bold lg:w-full ${
            selection?.type === "presentation" ? "bg-black text-white" : "bg-white text-slate-900 hover:bg-slate-100 dark:bg-slate-900 dark:text-slate-100"
          }`}
        >
          <BookOpen className="h-4 w-4 shrink-0 text-orange-500" aria-hidden="true" />
          Accueil et fin
        </button>
        {pages.map((p) => {
          const info = infoDePage(editor.settings, p);
          const nb = champs.filter((c) => numeroDePage(c) === p && !estSection(c)).length;
          const nbSections = champs.filter((c) => numeroDePage(c) === p && estSection(c)).length;
          const active = p === page && selection?.type !== "presentation";
          const conditionnelle = p !== pages[0] && info.show_if?.rules?.length > 0;
          return (
            <button
              key={p}
              type="button"
              onClick={() => { setPageActive(p); choisir({ type: "page", page: p }); }}
              className={`flex shrink-0 items-center gap-2.5 px-3 py-2 text-left lg:w-full ${
                active ? "bg-black text-white" : "bg-white text-slate-900 hover:bg-slate-100 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
              }`}
            >
              <span className={`flex h-7 w-7 shrink-0 items-center justify-center text-sm font-bold ${active ? "bg-orange-500 text-black" : "bg-slate-200 text-slate-800 dark:bg-slate-700 dark:text-white"}`}>{p}</span>
              <span className="min-w-0 flex-1">
                <span className="block max-w-[9rem] truncate text-sm font-bold lg:max-w-none">{info.title || `Page ${p}`}</span>
                <span className={`block text-xs ${active ? "text-slate-300" : "text-slate-500"}`}>
                  {nb} question{nb > 1 ? "s" : ""}{nbSections ? ` · ${nbSections} section${nbSections > 1 ? "s" : ""}` : ""}
                </span>
              </span>
              {conditionnelle && <Lock className="h-3.5 w-3.5 shrink-0 text-amber-500" aria-label="Accès sous condition" />}
            </button>
          );
        })}
        <button
          type="button"
          onClick={nouvellePage}
          className="flex shrink-0 items-center gap-2 border-2 border-dashed border-slate-300 px-3 py-2 text-sm font-bold text-slate-700 hover:border-black hover:text-black lg:w-full dark:border-slate-600 dark:text-slate-300"
        >
          <Plus className="h-4 w-4" aria-hidden="true" /> Nouvelle page
        </button>
      </div>
      <p className="hidden pt-3 text-xs leading-relaxed text-slate-500 lg:block">
        Une page de plus, c&apos;est un écran de plus. Pour regrouper des questions sur le même écran, ajoutez plutôt une <strong>section</strong>.
      </p>
    </nav>
  );

  return (
    <form onSubmit={enregistrer} className="space-y-4">
      {/* ════════ Barre du haut ════════ */}
      <div
        className="sticky z-30 -mx-4 -mt-5 border-b border-slate-300 bg-white px-4 py-3 lg:-mx-8 lg:-mt-7 lg:px-8 dark:border-slate-700 dark:bg-slate-950"
        style={{ top: "var(--app-header-h, 0px)" }}
      >
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={quitter} className="icon-btn" title="Retour aux formulaires">
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          </button>
          <div className="min-w-0 flex-1 basis-60">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              {editor.id ? "Formulaire" : "Nouveau formulaire"}
              {editor.slug && <span className="ml-2 font-mono normal-case tracking-normal">/f/{editor.slug}</span>}
              {!editor.id && brouillonLe && (
                <span className="ml-2 normal-case tracking-normal">
                  · brouillon gardé à {new Date(brouillonLe).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}
                </span>
              )}
            </p>
            <input
              aria-label="Titre du formulaire"
              className="w-full border-0 border-b-2 border-transparent bg-transparent px-0 py-0.5 text-xl font-bold text-[#F16E00] outline-none placeholder:text-slate-400 hover:border-slate-300 focus:border-black dark:text-[#FF7900]"
              placeholder="Titre du formulaire"
              value={editor.title}
              onChange={(e) => setEditor((p) => ({ ...p, title: e.target.value }))}
            />
          </div>
          <div className="segment" role="group" aria-label="Statut">
            {[["draft", "Brouillon"], ["active", "En ligne"]].map(([valeur, libelle]) => (
              <button
                key={valeur}
                type="button"
                onClick={() => setEditor((p) => ({ ...p, status: valeur }))}
                className={`segment-bouton ${editor.status === valeur ? "segment-bouton-actif" : ""}`}
              >
                {valeur === "active" && <span className={`h-2 w-2 ${editor.status === "active" ? "bg-emerald-400" : "bg-slate-400"}`} />}
                {libelle}
              </button>
            ))}
          </div>
          {editor.slug && (
            <a href={`/f/${editor.slug}`} target="_blank" rel="noopener noreferrer" className="btn-secondary px-3 py-2 text-sm">
              <Eye className="h-4 w-4" aria-hidden="true" /> Aperçu
            </a>
          )}
          {editor.id && editor.slug && (
            <button type="button" onClick={() => setFenetre("qr")} className="btn-secondary px-3 py-2 text-sm" title="QR code du formulaire">
              <QrCode className="h-4 w-4" aria-hidden="true" /> QR code
            </button>
          )}
          {editor.id && (
            <button
              type="button"
              onClick={() => setFenetre("activite")}
              className="btn-secondary max-w-[16rem] px-3 py-2 text-sm"
              title={activite ? `Activité : ${activite.title}` : "Rattacher ce formulaire à une activité"}
            >
              <CalendarCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="truncate">{activite ? activite.title : "Mettre en activité"}</span>
            </button>
          )}
          {editor.id && activite && aTraiter > 0 && (
            <button type="button" onClick={() => setFenetre("traiter")} className="btn-secondary border-orange-400 px-3 py-2 text-sm text-orange-800">
              <ListChecks className="h-4 w-4" aria-hidden="true" /> Traiter la liste
              <span className="bg-orange-600 px-1.5 text-xs font-bold text-white">{aTraiter}</span>
            </button>
          )}
          {editor.id && (
            <span className={`flex items-center gap-1.5 text-xs font-bold ${modifie ? "text-amber-700 dark:text-amber-400" : "text-slate-500"}`} role="status">
              <span className={`h-2 w-2 ${modifie ? "bg-amber-500" : "bg-emerald-500"}`} aria-hidden="true" />
              {modifie
                ? "Modifications non enregistrées"
                : enregistreLe
                  ? `Enregistré à ${enregistreLe.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}`
                  : "À jour"}
            </span>
          )}
          <button type="submit" className="btn-primary px-4 py-2 text-sm" disabled={saving}>
            <Save className="h-4 w-4" aria-hidden="true" />
            {saving ? "Enregistrement…" : editor.id ? "Enregistrer" : "Créer le formulaire"}
          </button>
        </div>
      </div>

      {/* ════════ Onglets ════════ */}
      <div className="onglets flex overflow-x-auto" role="tablist">
        {ONGLETS.map(({ id: oid, label, Icon }) => (
          <button
            key={oid}
            type="button"
            role="tab"
            aria-selected={onglet === oid}
            onClick={() => changerOnglet(oid)}
            className={`onglet ${onglet === oid ? "onglet-actif" : ""}`}
          >
            <Icon className="h-4 w-4" aria-hidden="true" />
            {label}
            {oid === "construction" && <span className="text-xs font-semibold text-slate-500">{nbQuestions} q. · {pages.length} p.</span>}
            {oid === "reponses" && editor.submissions_count > 0 && (
              <span className="bg-black px-1.5 py-0.5 text-xs font-bold text-white">{editor.submissions_count}</span>
            )}
          </button>
        ))}
      </div>

      {notice && (
        <div className="flex items-center justify-between gap-2 border-l-4 border-orange-500 bg-orange-50 px-4 py-2.5 text-sm text-slate-900 dark:bg-slate-900 dark:text-slate-100">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice("")} className="text-sm font-bold underline">Fermer</button>
        </div>
      )}
      {erreurs.length > 0 && (
        <div className="border-l-4 border-red-700 bg-red-50 px-4 py-3 text-sm text-red-900 dark:bg-red-950/40 dark:text-red-200" role="alert">
          <p className="mb-1 flex items-center gap-2 font-bold"><AlertCircle className="h-4 w-4" aria-hidden="true" /> À corriger avant d&apos;enregistrer</p>
          <ul className="space-y-0.5">
            {erreurs.map((err, i) => (
              <li key={i}>
                {err.cible
                  ? <button type="button" onClick={() => allerA(err.cible)} className="text-left underline decoration-red-300 underline-offset-2 hover:decoration-red-700">{err.message}</button>
                  : err.message}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* ════════ Construction ════════ */}
      {onglet === "construction" && (
        <div className="grid items-start gap-5 lg:grid-cols-[14rem_minmax(0,1fr)_22rem] xl:grid-cols-[15rem_minmax(0,1fr)_24rem]">
          <aside className="lg:sticky lg:top-[calc(var(--app-header-h,0px)+6rem)]">{listeDesPages}</aside>
          <div className="min-w-0">{canevas}</div>
          {grandEcran ? (
            <aside className="sticky top-[calc(var(--app-header-h,0px)+6rem)] max-h-[calc(100vh-var(--app-header-h,0px)-7rem)] overflow-y-auto border border-slate-300 bg-white dark:border-slate-700 dark:bg-slate-900">
              {panneau || (
                <div className="flex flex-col items-center px-6 py-12 text-center text-slate-500">
                  <MousePointerClick className="mb-3 h-8 w-8 text-slate-300" aria-hidden="true" />
                  <p className="font-bold text-slate-700 dark:text-slate-200">Rien de sélectionné</p>
                  <p className="mt-1 text-sm">Cliquez sur une question, une section ou l&apos;en-tête de la page pour la modifier ici.</p>
                </div>
              )}
            </aside>
          ) : panneau && createPortal(
            <div className="fixed inset-0 z-[70] flex flex-col bg-black/40" onClick={() => setSelection(null)}>
              <div
                className="charte-orange mt-auto max-h-[88vh] overflow-y-auto bg-white dark:bg-slate-900"
                onClick={(e) => e.stopPropagation()}
                role="dialog"
                aria-modal="true"
              >
                {panneau}
              </div>
            </div>,
            document.body
          )}
        </div>
      )}

      {onglet !== "construction" && (
        <div className={onglet === "reponses" ? "" : "max-w-3xl"}>
          {onglet === "apparence" && (
            <FormBrandingPanel
              settings={editor.settings}
              title={editor.title}
              description={editor.description}
              onChange={(maj) => setEditor((p) => ({ ...p, settings: typeof maj === "function" ? maj(p.settings) : maj }))}
            />
          )}
          {onglet === "settings" && (
            <FormSettingsPanel settings={editor.settings} onChange={(settings) => setEditor((p) => ({ ...p, settings }))} />
          )}
          {onglet === "reponses" && (editor.id ? (
            <FormSubmissionsPanel
              enActivite={Boolean(activite)}
              onTraiter={activite && aTraiter > 0 ? () => setFenetre("traiter") : null}
              formFields={champs}
              submissions={submissions}
              submissionsLoading={submissionsLoading}
              exportingFormat={exportingFormat}
              onExport={exporter}
              onDeleteSubmission={supprimerReponse}
            />
          ) : (
            <div className="border-2 border-dashed border-slate-300 py-12 text-center text-slate-500">
              <FileText className="mx-auto mb-2 h-8 w-8 text-slate-300" aria-hidden="true" />
              <p className="text-sm">Créez d&apos;abord le formulaire pour recevoir des réponses.</p>
            </div>
          ))}
        </div>
      )}

      {fenetre === "qr" && (
        <FenetreQrFormulaire form={{ title: editor.title, slug: editor.slug, status: base.current?.status || editor.status }} activite={activite} onClose={() => setFenetre(null)} />
      )}
      {fenetre === "activite" && (
        <MiseEnActivite
          form={{ id: editor.id, title: editor.title }}
          activite={activite}
          onClose={() => setFenetre(null)}
          onLie={(a) => { setActivite(a); setFenetre(null); }}
        />
      )}
      {fenetre === "traiter" && (
        <TraiterListe
          formId={editor.id}
          onClose={() => setFenetre(null)}
          onTraite={() => {
            api.get(`/forms/${editor.id}`).then((r) => setATraiter(Number(r.data?.a_traiter || 0))).catch(() => {});
            /* L'état « traitée » de chaque réponse a changé. */
            if (submissions.length) {
              api.get(`/forms/${editor.id}/submissions`).then((r) => setSubmissions(r.data || [])).catch(() => {});
            }
          }}
          onMettreEnActivite={() => setFenetre("activite")}
        />
      )}
    </form>
  );
}
