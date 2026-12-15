import { useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import DOMPurify from "dompurify";
import { ArrowLeft, ArrowRight, Check, Send, AlertCircle } from "lucide-react";
import { parcourir, champsManquants, reponsesRetenues, reponseManquante } from "./formulaires/parcours";

function apiBase() {
  return import.meta.env.VITE_API_URL || "http://localhost:3000";
}

function defaultSettings() {
  return {
    primary_color: "#0f766e",
    logo_url: "",
    header_image_url: "",
    open_at: null,
    close_at: null,
    submit_label: "Envoyer",
    success_message: "Merci, votre réponse a été enregistrée.",
    pages: [],
  };
}

function hexToRgba(hex, alpha) {
  const value = String(hex || "").replace("#", "").trim();
  if (!/^[0-9a-fA-F]{6}$/.test(value)) return `rgba(15, 118, 110, ${alpha})`;
  const n = Number.parseInt(value, 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

/* Texte noir ou blanc sur la couleur du formulaire, selon ce qui se lit le
   mieux : un jaune clair ne porte pas un texte blanc. */
function texteSur(hex) {
  const v = String(hex || "").replace("#", "");
  if (!/^[0-9a-fA-F]{6}$/.test(v)) return "#ffffff";
  const n = Number.parseInt(v, 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  /* Le contraste avec le noir contre le contraste avec le blanc : l'orange
     #FF7900 porte un texte noir (8:1), un vert foncé un texte blanc. */
  return (lum + 0.05) / 0.05 >= 1.05 / (lum + 0.05) ? "#000000" : "#ffffff";
}

function isMultiCheckbox(field) {
  return field?.type === "checkbox" && Array.isArray(field?.options) && field.options.length > 0;
}

/* ── Étoiles ── */
function StarRating({ value, onChange, couleur }) {
  const [survol, setSurvol] = useState(0);
  const affiche = survol || Number(value) || 0;
  return (
    <div className="mt-3 flex items-center gap-1">
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          aria-label={`${n} sur 5`}
          onMouseEnter={() => setSurvol(n)}
          onMouseLeave={() => setSurvol(0)}
          onClick={() => onChange(n)}
          className="text-3xl leading-none transition-transform hover:scale-110"
          style={{ color: n <= affiche ? couleur : "#d4d4d4" }}
        >
          ★
        </button>
      ))}
      {value ? <span className="ml-2 text-sm font-semibold text-neutral-600">{value}/5</span> : null}
    </div>
  );
}

/* ── Échelle : une rangée de cases à toucher ── */
function ScaleInput({ value, onChange, min, max, couleur }) {
  const lo = Number(min) || 1;
  const hi = Math.max(lo + 1, Number(max) || 10);
  const valeurs = [];
  for (let n = lo; n <= hi && valeurs.length < 21; n += 1) valeurs.push(n);
  return (
    <div className="mt-3">
      <div className="flex flex-wrap gap-1.5">
        {valeurs.map((n) => {
          const choisi = Number(value) === n;
          return (
            <button
              key={n}
              type="button"
              onClick={() => onChange(n)}
              className="h-10 min-w-[2.5rem] border-2 px-2 text-sm font-bold transition-colors"
              style={{
                borderColor: choisi ? couleur : "#d4d4d4",
                backgroundColor: choisi ? couleur : "#ffffff",
                color: choisi ? texteSur(couleur) : "#262626",
              }}
            >
              {n}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export default function PublicForm() {
  const { slug } = useParams();
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);
  const [form, setForm] = useState(null);
  const [values, setValues] = useState({});
  const [pageCourante, setPageCourante] = useState(null);
  const [historique, setHistorique] = useState([]);
  /* Les questions obligatoires restées vides ne sont signalées qu'après une
     tentative de passer à la suite : pas de rouge sur une page qu'on vient
     d'ouvrir. */
  const [tentative, setTentative] = useState(false);
  const haut = useRef(null);

  useEffect(() => {
    let annule = false;
    setLoading(true);
    setError("");
    setSuccess(false);
    fetch(`${apiBase()}/forms/public/${slug}`)
      .then(async (res) => {
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          throw new Error(data?.error || "Formulaire indisponible");
        }
        return res.json();
      })
      .then((data) => {
        if (annule) return;
        setForm(data);
        const initiales = {};
        for (const field of data.fields || []) {
          if (field.type === "separator") continue;
          if (isMultiCheckbox(field)) initiales[field.key] = [];
          else if (field.type === "checkbox") initiales[field.key] = false;
          else if (field.type === "scale" || field.type === "rating") initiales[field.key] = "";
          else initiales[field.key] = field.default_value ?? "";
        }
        setValues(initiales);
        setPageCourante(null);
        setHistorique([]);
      })
      .catch((err) => { if (!annule) setError(err.message || "Le formulaire n'a pas pu être chargé."); })
      .finally(() => { if (!annule) setLoading(false); });
    return () => { annule = true; };
  }, [slug]);

  const settings = useMemo(() => ({ ...defaultSettings(), ...(form?.settings || {}) }), [form]);
  const couleur = /^#[0-9a-f]{6}$/i.test(settings.primary_color) ? settings.primary_color : "#0f766e";
  const surCouleur = texteSur(couleur);
  const imageMode = ["bandeau", "affiche", "fond"].includes(settings.image_mode) ? settings.image_mode : "bandeau";

  /* Le parcours, recalculé à chaque réponse : quelles pages, sections et
     questions s'appliquent à cette personne. */
  const parcours = useMemo(
    () => parcourir(form?.fields || [], settings.pages, values),
    [form, settings.pages, values]
  );
  const chemin = parcours.chemin;
  const indexCourant = useMemo(() => {
    if (!chemin.length) return 0;
    if (pageCourante === null) return 0;
    const exact = chemin.findIndex((p) => p.numero === pageCourante);
    if (exact >= 0) return exact;
    /* La page ouverte vient d'être fermée par une réponse : on se replace
       sur la dernière page encore au programme avant elle. */
    let repli = 0;
    chemin.forEach((p, i) => { if (p.numero < pageCourante) repli = i; });
    return repli;
  }, [chemin, pageCourante]);
  const pageAffichee = chemin[indexCourant] || null;
  const derniere = indexCourant >= chemin.length - 1;

  const manquantsIci = useMemo(
    () => (pageAffichee ? champsManquants(parcours, values, pageAffichee.numero) : []),
    [parcours, values, pageAffichee]
  );

  const remonter = () => {
    requestAnimationFrame(() => haut.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
  };

  const updateValue = (key, value) => setValues((prev) => ({ ...prev, [key]: value }));
  const toggleArrayValue = (key, option) =>
    setValues((prev) => {
      const cur = Array.isArray(prev[key]) ? prev[key] : [];
      return { ...prev, [key]: cur.includes(option) ? cur.filter((v) => v !== option) : [...cur, option] };
    });

  const suivante = () => {
    setError("");
    if (manquantsIci.length) {
      setTentative(true);
      setError(manquantsIci.length > 1
        ? `${manquantsIci.length} questions obligatoires attendent une réponse.`
        : "Une question obligatoire attend une réponse.");
      return;
    }
    const prochaine = chemin[indexCourant + 1];
    if (!prochaine) return;
    setTentative(false);
    setHistorique((h) => [...h, pageAffichee.numero]);
    setPageCourante(prochaine.numero);
    remonter();
  };

  const precedente = () => {
    setError("");
    setTentative(false);
    const numeros = chemin.map((p) => p.numero);
    const pile = [...historique];
    while (pile.length) {
      const p = pile.pop();
      if (numeros.includes(p)) {
        setHistorique(pile);
        setPageCourante(p);
        remonter();
        return;
      }
    }
    if (indexCourant > 0) setPageCourante(chemin[indexCourant - 1].numero);
    remonter();
  };

  const envoyer = async (e) => {
    e.preventDefault();
    if (!derniere) { suivante(); return; }
    setError("");
    const manquants = champsManquants(parcours, values);
    if (manquants.length) {
      setTentative(true);
      const page = chemin.find((p) => p.sections.some((s) => s.champs.some((c) => c.key === manquants[0].key)));
      if (page) setPageCourante(page.numero);
      setError("Des questions obligatoires attendent une réponse.");
      remonter();
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch(`${apiBase()}/forms/public/${slug}/submissions`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        /* Seules les réponses aux questions posées partent : ce qu'on a
           saisi sur une page devenue hors parcours n'est pas envoyé. */
        body: JSON.stringify({ values: reponsesRetenues(parcours, values) }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || "L'envoi a échoué.");
      if (data?.redirect_url && /^https?:\/\//i.test(data.redirect_url)) {
        window.location.assign(data.redirect_url);
        return;
      }
      setSuccess(true);
      remonter();
    } catch (err) {
      setError(err.message || "L'envoi a échoué.");
    } finally {
      setSubmitting(false);
    }
  };

  /* ── Une question ── */
  const renderField = (field) => {
    const val = values[field.key];
    const enDefaut = tentative && reponseManquante(field, val);
    const idChamp = `q-${field.key}`;
    const choixStyle = (choisi) => ({
      borderColor: choisi ? couleur : "#d4d4d4",
      backgroundColor: choisi ? hexToRgba(couleur, 0.08) : "#ffffff",
    });

    return (
      <div
        key={field.key}
        className={`border-l-4 bg-white px-5 py-4 transition-colors sm:px-8 ${enDefaut ? "border-red-600" : "border-transparent"}`}
      >
        <label id={`${idChamp}-libelle`} htmlFor={idChamp} className="block text-base font-bold leading-snug text-neutral-900">
          {field.label}
          {field.required && <span className="ml-1" style={{ color: couleur }} aria-hidden="true">*</span>}
          {field.required && <span className="sr-only"> (obligatoire)</span>}
        </label>
        {field.help_text && <p className="mt-1 text-sm text-neutral-600">{field.help_text}</p>}

        {field.type === "textarea" && (
          <textarea
            id={idChamp}
            className="mt-3 min-h-28 w-full border-2 border-neutral-300 bg-white px-3 py-2.5 text-base text-neutral-900 outline-none transition-colors focus:border-neutral-900"
            value={val || ""}
            onChange={(e) => updateValue(field.key, e.target.value)}
            placeholder={field.placeholder || ""}
            minLength={field.min_length || undefined}
            maxLength={field.max_length || undefined}
          />
        )}

        {field.type === "select" && (
          <select
            id={idChamp}
            className="mt-3 w-full border-2 border-neutral-300 bg-white px-3 py-2.5 text-base text-neutral-900 outline-none focus:border-neutral-900"
            value={val || ""}
            onChange={(e) => updateValue(field.key, e.target.value)}
          >
            <option value="">— Choisir —</option>
            {(field.options || []).map((opt) => <option key={opt} value={opt}>{opt}</option>)}
          </select>
        )}

        {(field.type === "radio" || isMultiCheckbox(field)) && (
          <div className="mt-3 grid gap-2 sm:grid-cols-2" role={field.type === "radio" ? "radiogroup" : "group"} aria-labelledby={`${idChamp}-libelle`}>
            {(field.options || []).map((opt) => {
              const multiple = field.type !== "radio";
              const choisi = multiple ? Array.isArray(val) && val.includes(opt) : val === opt;
              return (
                <button
                  key={opt}
                  type="button"
                  role={multiple ? "checkbox" : "radio"}
                  aria-checked={choisi}
                  onClick={() => (multiple ? toggleArrayValue(field.key, opt) : updateValue(field.key, opt))}
                  className="flex items-center gap-3 border-2 px-3.5 py-3 text-left text-sm font-semibold text-neutral-900 transition-colors hover:border-neutral-500"
                  style={choixStyle(choisi)}
                >
                  <span
                    className={`flex h-5 w-5 shrink-0 items-center justify-center border-2 ${multiple ? "" : "rounded-full"}`}
                    style={{ borderColor: choisi ? couleur : "#a3a3a3", backgroundColor: choisi ? couleur : "#ffffff" }}
                  >
                    {choisi && (multiple
                      ? <Check className="h-3.5 w-3.5" style={{ color: surCouleur }} strokeWidth={3} />
                      : <span className="h-2 w-2 rounded-full" style={{ backgroundColor: surCouleur }} />)}
                  </span>
                  {opt}
                </button>
              );
            })}
          </div>
        )}

        {field.type === "checkbox" && !isMultiCheckbox(field) && (
          <label className="mt-3 flex cursor-pointer items-center gap-3 text-sm font-semibold text-neutral-900">
            <input
              id={idChamp}
              type="checkbox"
              className="h-5 w-5"
              checked={Boolean(val)}
              onChange={(e) => updateValue(field.key, e.target.checked)}
              style={{ accentColor: couleur }}
            />
            {field.placeholder || "Je confirme"}
          </label>
        )}

        {field.type === "yes_no" && (
          <div className="mt-3 grid grid-cols-2 gap-2" role="radiogroup" aria-labelledby={`${idChamp}-libelle`}>
            {["Oui", "Non"].map((opt) => {
              const choisi = val === opt;
              return (
                <button
                  key={opt}
                  type="button"
                  role="radio"
                  aria-checked={choisi}
                  onClick={() => updateValue(field.key, opt)}
                  className="border-2 py-3 text-sm font-bold transition-colors"
                  style={{
                    borderColor: choisi ? couleur : "#d4d4d4",
                    backgroundColor: choisi ? couleur : "#ffffff",
                    color: choisi ? surCouleur : "#262626",
                  }}
                >
                  {opt}
                </button>
              );
            })}
          </div>
        )}

        {field.type === "rating" && <StarRating value={val} onChange={(v) => updateValue(field.key, v)} couleur={couleur} />}
        {field.type === "scale" && (
          <ScaleInput value={val} onChange={(v) => updateValue(field.key, v)} min={field.min} max={field.max} couleur={couleur} />
        )}

        {["text", "email", "phone", "url", "number", "date", "time"].includes(field.type) && (
          <input
            id={idChamp}
            type={["email", "number", "date", "time", "url"].includes(field.type) ? field.type : field.type === "phone" ? "tel" : "text"}
            inputMode={field.type === "phone" ? "tel" : field.type === "number" ? "decimal" : undefined}
            className="mt-3 w-full border-2 border-neutral-300 bg-white px-3 py-2.5 text-base text-neutral-900 outline-none transition-colors focus:border-neutral-900"
            value={val ?? ""}
            onChange={(e) => updateValue(field.key, e.target.value)}
            placeholder={field.placeholder || ""}
            min={field.min || undefined}
            max={field.max || undefined}
            minLength={field.min_length || undefined}
            maxLength={field.max_length || undefined}
          />
        )}

        {enDefaut && (
          <p className="mt-2 flex items-center gap-1.5 text-sm font-semibold text-red-700">
            <AlertCircle className="h-4 w-4" aria-hidden="true" /> Réponse obligatoire
          </p>
        )}
      </div>
    );
  };

  /* Deux questions « moitié » qui se suivent partagent une ligne. */
  const enLignes = (champs) => {
    const lignes = [];
    for (let i = 0; i < champs.length; i += 1) {
      const f = champs[i];
      if (f.col_span === "half" && champs[i + 1]?.col_span === "half") {
        lignes.push([f, champs[i + 1]]);
        i += 1;
      } else lignes.push([f]);
    }
    return lignes;
  };

  if (loading) {
    return <div className="police-formulaire flex min-h-screen items-center justify-center bg-neutral-100 text-neutral-500">Chargement du formulaire…</div>;
  }
  if (error && !form) {
    return (
      <div className="police-formulaire flex min-h-screen items-center justify-center bg-neutral-100 px-4">
        <div className="max-w-xl border-l-4 border-red-700 bg-white p-6 text-neutral-900">
          <p className="font-bold">Ce formulaire n&apos;est pas disponible.</p>
          <p className="mt-1 text-sm text-neutral-600">{error}</p>
        </div>
      </div>
    );
  }

  const infoPage = pageAffichee?.info;
  const nbEtapes = Math.max(1, chemin.length);

  return (
    <div
      className="police-formulaire min-h-screen px-4 py-8 sm:px-6 sm:py-12"
      style={
        imageMode === "fond" && settings.header_image_url
          ? {
              backgroundImage: `linear-gradient(180deg, rgba(0,0,0,0.35), rgba(0,0,0,0.55)), url("${settings.header_image_url}")`,
              backgroundSize: "cover",
              backgroundPosition: "center",
              backgroundAttachment: "fixed",
            }
          : { background: `linear-gradient(180deg, ${hexToRgba(couleur, 0.12)} 0, ${hexToRgba(couleur, 0.12)} 16rem, #f5f5f5 16rem)` }
      }
    >
      <div ref={haut} className="mx-auto max-w-2xl scroll-mt-4 space-y-4">
        {/* ── En-tête ── */}
        <header className="overflow-hidden bg-white">
          <div className="h-2" style={{ backgroundColor: couleur }} />
          {imageMode === "affiche" && settings.header_image_url && (
            <img src={settings.header_image_url} alt={form?.title || "Affiche"} className="block h-auto w-full" />
          )}
          {imageMode === "bandeau" && settings.header_image_url && (
            <img src={settings.header_image_url} alt="" className="block h-40 w-full object-cover sm:h-48" />
          )}
          <div className="px-5 py-6 sm:px-8 sm:py-7">
            {settings.logo_url && <img src={settings.logo_url} alt="Logo" className="mb-4 h-11 w-auto object-contain" />}
            <h1 className="text-2xl font-bold leading-tight text-neutral-900 sm:text-3xl">{form?.title || "Formulaire"}</h1>
            {form?.description && indexCourant === 0 && !success && (
              <div
                className="prose prose-sm mt-3 max-w-none text-neutral-700"
                dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(form.description) }}
              />
            )}
            {!success && nbEtapes > 1 && (
              <div className="mt-5">
                <div className="mb-1.5 flex items-center justify-between text-xs font-bold uppercase tracking-wider text-neutral-500">
                  <span>Étape {indexCourant + 1} sur {nbEtapes}</span>
                  <span>{Math.round(((indexCourant + 1) / nbEtapes) * 100)} %</span>
                </div>
                <div className="flex gap-1" aria-hidden="true">
                  {chemin.map((p, i) => (
                    <span key={p.numero} className="h-1.5 flex-1 transition-colors" style={{ backgroundColor: i <= indexCourant ? couleur : "#e5e5e5" }} />
                  ))}
                </div>
              </div>
            )}
          </div>
        </header>

        {success ? (
          <section className="bg-white px-5 py-8 sm:px-8">
            <span className="flex h-12 w-12 items-center justify-center" style={{ backgroundColor: couleur, color: surCouleur }}>
              <Check className="h-7 w-7" strokeWidth={3} aria-hidden="true" />
            </span>
            <h2 className="mt-4 text-xl font-bold text-neutral-900">Réponse envoyée</h2>
            <div className="prose prose-sm mt-2 max-w-none text-neutral-700" dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(settings.success_message) }} />
          </section>
        ) : (
          <form onSubmit={envoyer} className="space-y-4" noValidate>
            {(infoPage?.title || infoPage?.description) && (
              <div className="bg-white px-5 py-4 sm:px-8" style={{ borderLeft: `6px solid ${couleur}` }}>
                {infoPage.title && <h2 className="text-lg font-bold text-neutral-900">{infoPage.title}</h2>}
                {infoPage.description && <p className="mt-1 whitespace-pre-line text-sm text-neutral-600">{infoPage.description}</p>}
              </div>
            )}

            {pageAffichee?.sections.map((section, si) => (
              <section key={section.entete?.key || `s-${si}`} className="space-y-px">
                {section.entete && (
                  <div className="px-5 pb-2 pt-4 sm:px-8" style={{ backgroundColor: couleur, color: surCouleur }}>
                    <h2 className="text-lg font-bold leading-snug">{section.entete.label}</h2>
                    {section.entete.help_text && <p className="mt-0.5 whitespace-pre-line text-sm opacity-90">{section.entete.help_text}</p>}
                  </div>
                )}
                <div className="space-y-px bg-neutral-200">
                  {enLignes(section.champs).map((ligne) => (
                    ligne.length === 2
                      ? <div key={ligne[0].key} className="grid gap-px sm:grid-cols-2">{ligne.map(renderField)}</div>
                      : renderField(ligne[0])
                  ))}
                </div>
              </section>
            ))}

            {!pageAffichee && (
              <div className="bg-white px-5 py-4 text-sm text-neutral-600">Aucune question ne vous concerne : vous pouvez envoyer le formulaire.</div>
            )}

            {error && (
              <div className="flex items-start gap-2 border-l-4 border-red-700 bg-white px-4 py-3 text-sm font-semibold text-red-800" role="alert">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /> {error}
              </div>
            )}

            <div className="flex items-center justify-between gap-3 bg-white px-5 py-4 sm:px-8">
              <button
                type="button"
                onClick={precedente}
                disabled={indexCourant <= 0}
                className="inline-flex items-center gap-2 border-2 border-neutral-900 px-4 py-2.5 text-sm font-bold text-neutral-900 transition-colors hover:bg-neutral-900 hover:text-white disabled:invisible"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Précédent
              </button>
              {/* Deux boutons distincts (clés différentes), jamais le même
                  élément qui changerait de type : sinon, le clic sur
                  « Continuer » qui mène à la dernière page transformait le
                  bouton en « Envoyer » avant la fin du clic, et le
                  formulaire partait. */}
              {derniere ? (
                <button
                  key="envoyer"
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center gap-2 px-5 py-3 text-sm font-bold transition-opacity hover:opacity-90 disabled:opacity-60"
                  style={{ backgroundColor: couleur, color: surCouleur }}
                >
                  <Send className="h-4 w-4" aria-hidden="true" />
                  {submitting ? "Envoi…" : settings.submit_label || "Envoyer"}
                </button>
              ) : (
                <button
                  key="continuer"
                  type="button"
                  onClick={suivante}
                  className="inline-flex items-center gap-2 px-5 py-3 text-sm font-bold transition-opacity hover:opacity-90"
                  style={{ backgroundColor: couleur, color: surCouleur }}
                >
                  Continuer <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
