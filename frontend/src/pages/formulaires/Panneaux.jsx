import { useEffect, useRef, useState } from "react";
import {
  X, Plus, Copy, Trash2, ChevronDown, ArrowUp, ArrowDown, Lock, Info,
} from "lucide-react";
import RichTextEditor from "../../components/RichTextEditor";
import { ConditionsEditor, SautsEditor } from "./Conditions";
import { FIELD_TYPES, SECTION_TYPE, TYPES_A_OPTIONS, TYPES_A_SAUT, typeDeChamp } from "./constants";
import { numeroDePage, sectionsDeLaPage, estSection } from "./structure";

/* ===== Petites briques ===== */

export function Bloc({ titre, children, aide }) {
  return (
    <section className="space-y-3 border-t border-slate-200 px-4 py-4 first:border-t-0 dark:border-slate-700">
      <div>
        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-900 dark:text-slate-100">{titre}</h3>
        {aide && <p className="mt-0.5 text-xs text-slate-500">{aide}</p>}
      </div>
      {children}
    </section>
  );
}

function Champ({ libelle, aide, children, htmlFor }) {
  return (
    <div className="space-y-1">
      {libelle && <label htmlFor={htmlFor} className="block text-sm font-bold text-slate-800 dark:text-slate-200">{libelle}</label>}
      {children}
      {aide && <p className="text-xs leading-snug text-slate-500">{aide}</p>}
    </div>
  );
}

function Interrupteur({ actif, onChange, libelle, aide }) {
  return (
    <button type="button" role="switch" aria-checked={actif} onClick={() => onChange(!actif)} className="flex w-full items-start gap-3 text-left">
      <span className={`relative mt-0.5 h-6 w-11 shrink-0 border-2 transition-colors ${actif ? "border-orange-500 bg-orange-500" : "border-slate-400 bg-white dark:bg-slate-800"}`}>
        <span className={`absolute top-0.5 h-4 w-4 transition-all ${actif ? "left-[22px] bg-black" : "left-0.5 bg-slate-400"}`} />
      </span>
      <span>
        <span className="block text-sm font-bold text-slate-900 dark:text-slate-100">{libelle}</span>
        {aide && <span className="block text-xs text-slate-500">{aide}</span>}
      </span>
    </button>
  );
}

export function EnTeteDePanneau({ Icon, surtitre, titre, onFermer }) {
  return (
    <div className="flex items-start gap-3 border-b-4 border-orange-500 bg-black px-4 py-3 text-white">
      {Icon && <Icon className="mt-0.5 h-5 w-5 shrink-0 text-orange-500" aria-hidden="true" />}
      <div className="min-w-0 flex-1">
        <p className="text-[11px] font-bold uppercase tracking-wider text-orange-500">{surtitre}</p>
        <p className="truncate text-sm font-bold">{titre}</p>
      </div>
      {onFermer && (
        <button type="button" onClick={onFermer} className="p-1 text-white hover:text-orange-500" title="Fermer">
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

/* Les options d'une question à choix. Une saisie locale, validée en
   quittant le champ : sinon, sur téléphone, chaque lettre refermait le
   clavier. */
function ListeDOptions({ options, onChange }) {
  const [local, setLocal] = useState(options || []);
  const dernier = useRef(null);
  useEffect(() => { setLocal(options || []); }, [options]);
  const valider = (liste) => onChange(liste.map((o) => String(o).trim()).filter(Boolean));
  return (
    <div className="space-y-1.5">
      {local.map((option, i) => (
        <div key={i} className="flex items-center gap-1.5">
          <span className="w-5 text-right text-xs font-bold tabular-nums text-slate-400">{i + 1}</span>
          <input
            ref={i === local.length - 1 ? dernier : undefined}
            className="input flex-1 py-1.5 text-sm"
            value={option}
            placeholder={`Option ${i + 1}`}
            onChange={(e) => setLocal(local.map((o, j) => (j === i ? e.target.value : o)))}
            onBlur={() => valider(local)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                const suite = [...local, ""];
                setLocal(suite);
                valider(local);
                setTimeout(() => dernier.current?.focus(), 30);
              }
            }}
          />
          <button
            type="button"
            className="icon-btn icon-btn-danger h-8 w-8"
            title="Retirer cette option"
            onClick={() => { const suite = local.filter((_, j) => j !== i); setLocal(suite); valider(suite); }}
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={() => { setLocal([...local, ""]); setTimeout(() => dernier.current?.focus(), 30); }}
        className="inline-flex items-center gap-1.5 text-sm font-bold text-orange-700 hover:underline dark:text-orange-400"
      >
        <Plus className="h-4 w-4" aria-hidden="true" /> Ajouter une option
      </button>
    </div>
  );
}

/* Le choix du type : une grille d'icônes, ouverte à la demande. */
function ChoixDuType({ valeur, onChange }) {
  const [ouvert, setOuvert] = useState(false);
  const actuel = typeDeChamp(valeur);
  return (
    <div>
      <button
        type="button"
        onClick={() => setOuvert((v) => !v)}
        className="input flex items-center justify-between gap-2 py-2 text-sm"
        aria-expanded={ouvert}
      >
        <span className="flex items-center gap-2 font-bold">
          <actuel.Icon className="h-4 w-4 text-orange-600" aria-hidden="true" />
          {actuel.label}
        </span>
        <ChevronDown className={`h-4 w-4 transition-transform ${ouvert ? "rotate-180" : ""}`} aria-hidden="true" />
      </button>
      {ouvert && (
        <div className="mt-1 grid grid-cols-2 gap-1 border border-slate-300 bg-white p-1 dark:border-slate-600 dark:bg-slate-900">
          {FIELD_TYPES.map((t) => (
            <button
              key={t.value}
              type="button"
              onClick={() => { onChange(t.value); setOuvert(false); }}
              className={`flex items-center gap-2 px-2 py-1.5 text-left text-xs font-semibold transition-colors ${
                t.value === valeur ? "bg-black text-white" : "text-slate-800 hover:bg-orange-50 dark:text-slate-200 dark:hover:bg-slate-800"
              }`}
            >
              <t.Icon className={`h-4 w-4 shrink-0 ${t.value === valeur ? "text-orange-500" : "text-orange-600"}`} aria-hidden="true" />
              {t.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function NoteObligatoire({ children }) {
  return (
    <p className="flex items-start gap-2 bg-slate-100 p-2.5 text-xs leading-snug text-slate-700 dark:bg-slate-800 dark:text-slate-300">
      <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-orange-600" aria-hidden="true" />
      <span>{children}</span>
    </p>
  );
}

/* Une clé lisible tirée d'un texte : « Votre âge » → « votre_age ». */
export function cleDepuis(texte) {
  return String(texte || "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "")
    .slice(0, 40)
    .replace(/_$/, "");
}

/* ===== La question ===== */

export function PanneauQuestion({ champ, champs, pages, questionsAvant, onUpdate, onRemove, onDuplicate, onCleChange, onDeplacer, onFermer }) {
  const [cle, setCle] = useState(champ.key || "");
  useEffect(() => { setCle(champ.key || ""); }, [champ.key]);
  const page = numeroDePage(champ);
  const aOptions = TYPES_A_OPTIONS.includes(champ.type) && champ.type !== "yes_no";
  const aSaut = TYPES_A_SAUT.includes(champ.type);
  const aMinMax = ["number", "scale"].includes(champ.type);
  const aLongueur = ["text", "textarea", "email", "url"].includes(champ.type);
  const sections = sectionsDeLaPage(champs, page).filter((s) => s.entete);
  const sectionActuelle = sections.find((s) => s.questions.some((q) => q.champ._id === champ._id));
  const type = typeDeChamp(champ.type);

  const changerType = (nouveau) => {
    const patch = { type: nouveau };
    if (!TYPES_A_SAUT.includes(nouveau)) patch.jump_rules = [];
    if (nouveau === "yes_no") patch.options = ["Oui", "Non"];
    else if (TYPES_A_OPTIONS.includes(nouveau) && !(champ.options || []).length) patch.options = ["Option 1", "Option 2"];
    onUpdate(patch);
  };
  const changerOptions = (options) => {
    /* Un saut lié à une option retirée n'a plus de raison d'être. */
    onUpdate({ options, jump_rules: (champ.jump_rules || []).filter((r) => options.includes(String(r.value))) });
  };

  return (
    <div>
      <EnTeteDePanneau Icon={type.Icon} surtitre={`Question · page ${page}`} titre={champ.label || "Sans titre"} onFermer={onFermer} />

      <Bloc titre="Question">
        <Champ libelle="Intitulé" htmlFor="q-intitule">
          <textarea
            id="q-intitule"
            rows={2}
            className="input resize-y text-sm font-semibold"
            placeholder="La question posée"
            value={champ.label || ""}
            onChange={(e) => onUpdate({ label: e.target.value })}
            onBlur={() => {
              /* Une question toute neuve prend une clé tirée de son
                 intitulé : c'est le nom de sa colonne dans l'export. Une
                 question déjà enregistrée garde la sienne, pour ne pas
                 séparer ses anciennes réponses des nouvelles. */
              if (!champ._nouvelle || !/^champ_\d+$/.test(champ.key || "")) return;
              const base = cleDepuis(champ.label);
              if (!base || /^question_\d+$/.test(base)) return;
              const prises = new Set(champs.filter((c) => c._id !== champ._id).map((c) => c.key));
              let cle = base;
              for (let n = 2; prises.has(cle); n += 1) cle = `${base}_${n}`;
              onCleChange(champ.key, cle);
            }}
          />
        </Champ>
        <Champ libelle="Type de réponse">
          <ChoixDuType valeur={champ.type} onChange={changerType} />
        </Champ>
        <Interrupteur
          actif={Boolean(champ.required)}
          onChange={(required) => onUpdate({ required })}
          libelle="Réponse obligatoire"
          aide="Exigée seulement des personnes à qui la question est posée."
        />
      </Bloc>

      {aOptions && (
        <Bloc titre="Réponses proposées" aide="Entrée pour passer à l'option suivante.">
          <ListeDOptions options={champ.options || []} onChange={changerOptions} />
        </Bloc>
      )}

      {aSaut && (
        <Bloc titre="Selon la réponse" aide="Où mène chaque réponse. Par défaut, on continue à la question suivante.">
          <SautsEditor question={champ} pages={pages} pageCourante={page} onChange={(jump_rules) => onUpdate({ jump_rules })} />
        </Bloc>
      )}

      <Bloc titre="Affichage conditionnel">
        <ConditionsEditor
          condition={champ.show_if}
          questions={questionsAvant}
          onChange={(show_if) => onUpdate({ show_if })}
          intitule="Posée seulement si"
          libreAcces="Posée à toutes les personnes qui arrivent à sa section."
        />
      </Bloc>

      <Bloc titre="Aide à la saisie">
        <Champ libelle="Texte d'aide" aide="Affiché sous l'intitulé.">
          <input className="input text-sm" value={champ.help_text || ""} onChange={(e) => onUpdate({ help_text: e.target.value })} />
        </Champ>
        {!["select", "radio", "yes_no", "rating", "scale"].includes(champ.type) && (
          <Champ libelle={champ.type === "checkbox" && !(champ.options || []).length ? "Texte de la case" : "Exemple dans le champ"}>
            <input className="input text-sm" value={champ.placeholder || ""} onChange={(e) => onUpdate({ placeholder: e.target.value })} />
          </Champ>
        )}
        {!["checkbox", "rating", "yes_no"].includes(champ.type) && (
          <Champ libelle="Réponse pré-remplie">
            <input className="input text-sm" value={champ.default_value || ""} onChange={(e) => onUpdate({ default_value: e.target.value })} />
          </Champ>
        )}
        {(aMinMax || aLongueur) && (
          <div className="grid grid-cols-2 gap-2">
            <Champ libelle={aMinMax ? "Minimum" : "Longueur min."}>
              <input type="number" className="input text-sm" value={(aMinMax ? champ.min : champ.min_length) ?? ""}
                onChange={(e) => onUpdate(aMinMax ? { min: e.target.value } : { min_length: e.target.value })} />
            </Champ>
            <Champ libelle={aMinMax ? "Maximum" : "Longueur max."}>
              <input type="number" className="input text-sm" value={(aMinMax ? champ.max : champ.max_length) ?? ""}
                onChange={(e) => onUpdate(aMinMax ? { max: e.target.value } : { max_length: e.target.value })} />
            </Champ>
          </div>
        )}
      </Bloc>

      <Bloc titre="Emplacement">
        <div className="grid grid-cols-2 gap-2">
          <Champ libelle="Page">
            <select className="input text-sm" value={page} onChange={(e) => onDeplacer(Number(e.target.value), null)}>
              {[...pages, Math.max(...pages) + 1].map((p) => (
                <option key={p} value={p}>{p > Math.max(...pages) ? `Nouvelle page ${p}` : `Page ${p}`}</option>
              ))}
            </select>
          </Champ>
          <Champ libelle="Largeur">
            <select className="input text-sm" value={champ.col_span || "full"} onChange={(e) => onUpdate({ col_span: e.target.value })}>
              <option value="full">Pleine</option>
              <option value="half">Moitié</option>
            </select>
          </Champ>
        </div>
        {sections.length > 0 && (
          <Champ libelle="Section">
            <select
              className="input text-sm"
              value={sectionActuelle?.entete._id || ""}
              onChange={(e) => onDeplacer(page, e.target.value || null)}
            >
              <option value="">(en tête de page, sans section)</option>
              {sections.map((s) => <option key={s.entete._id} value={s.entete._id}>{s.entete.label || "Section sans titre"}</option>)}
            </select>
          </Champ>
        )}
      </Bloc>

      <Bloc titre="Avancé">
        <Champ libelle="Clé" aide="Nom de la colonne dans l'export. Les conditions qui l'utilisent suivent si vous la changez.">
          <input
            className="input font-mono text-sm"
            value={cle}
            onChange={(e) => setCle(e.target.value)}
            onBlur={(e) => {
              const propre = cleDepuis(e.target.value);
              if (propre && propre !== champ.key) onCleChange(champ.key, propre);
              else setCle(champ.key || "");
            }}
          />
        </Champ>
      </Bloc>

      <div className="flex gap-2 border-t border-slate-200 p-4 dark:border-slate-700">
        <button type="button" onClick={onDuplicate} className="btn-secondary flex-1 py-2 text-sm">
          <Copy className="h-4 w-4" aria-hidden="true" /> Dupliquer
        </button>
        <button type="button" onClick={onRemove} className="btn flex-1 border-2 border-red-700 py-2 text-sm text-red-700 hover:bg-red-700 hover:text-white">
          <Trash2 className="h-4 w-4" aria-hidden="true" /> Supprimer
        </button>
      </div>
    </div>
  );
}

/* ===== La section ===== */

export function PanneauSection({ section, nbQuestions, pages, questionsAvant, peutMonter, peutDescendre, onUpdate, onMonter, onDescendre, onDeplacerPage, onSupprimer, onFermer }) {
  const page = numeroDePage(section);
  return (
    <div>
      <EnTeteDePanneau Icon={SECTION_TYPE.Icon} surtitre={`Section · page ${page}`} titre={section.label || "Sans titre"} onFermer={onFermer} />

      <Bloc titre="Section">
        <Champ libelle="Titre" htmlFor="s-titre">
          <input id="s-titre" className="input text-sm font-semibold" value={section.label || ""} onChange={(e) => onUpdate({ label: e.target.value })} />
        </Champ>
        <Champ libelle="Introduction" aide="Quelques mots affichés sous le titre (facultatif).">
          <textarea rows={3} className="input resize-y text-sm" value={section.help_text || ""} onChange={(e) => onUpdate({ help_text: e.target.value })} />
        </Champ>
      </Bloc>

      <Bloc titre="Accès à la section">
        <ConditionsEditor
          condition={section.show_if}
          questions={questionsAvant}
          onChange={(show_if) => onUpdate({ show_if })}
          intitule="Proposée seulement si"
          libreAcces="Proposée à toutes les personnes qui arrivent à cette page."
        />
        {section.show_if?.rules?.length > 0 && (
          <NoteObligatoire>
            Les autres personnes ne voient pas cette section : ses {nbQuestions} question{nbQuestions > 1 ? "s" : ""}, même obligatoires, ne leur sont pas demandées et rien n&apos;en est enregistré.
          </NoteObligatoire>
        )}
      </Bloc>

      <Bloc titre="Emplacement">
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-secondary px-3 py-1.5 text-sm" onClick={onMonter} disabled={!peutMonter}>
            <ArrowUp className="h-4 w-4" aria-hidden="true" /> Monter
          </button>
          <button type="button" className="btn-secondary px-3 py-1.5 text-sm" onClick={onDescendre} disabled={!peutDescendre}>
            <ArrowDown className="h-4 w-4" aria-hidden="true" /> Descendre
          </button>
        </div>
        <Champ libelle="Page" aide="La section part avec ses questions.">
          <select className="input text-sm" value={page} onChange={(e) => onDeplacerPage(Number(e.target.value))}>
            {[...pages, Math.max(...pages) + 1].map((p) => (
              <option key={p} value={p}>{p > Math.max(...pages) ? `Nouvelle page ${p}` : `Page ${p}`}</option>
            ))}
          </select>
        </Champ>
      </Bloc>

      <div className="space-y-2 border-t border-slate-200 p-4 dark:border-slate-700">
        <button type="button" onClick={() => onSupprimer(false)} className="btn-secondary w-full py-2 text-sm">
          <Trash2 className="h-4 w-4" aria-hidden="true" /> Retirer le titre, garder les questions
        </button>
        <button type="button" onClick={() => onSupprimer(true)} className="btn w-full border-2 border-red-700 py-2 text-sm text-red-700 hover:bg-red-700 hover:text-white">
          <Trash2 className="h-4 w-4" aria-hidden="true" /> Supprimer la section et ses questions
        </button>
      </div>
    </div>
  );
}

/* ===== La page ===== */

export function PanneauPage({ info, premiere, nbPages, questionsAvant, onUpdate, onSupprimer, onFermer, Icon }) {
  return (
    <div>
      <EnTeteDePanneau Icon={Icon} surtitre={`Page ${info.page} sur ${nbPages}`} titre={info.title || `Page ${info.page}`} onFermer={onFermer} />

      <Bloc titre="Page">
        <Champ libelle="Titre de la page" aide="Facultatif. Affiché en tête de la page.">
          <input className="input text-sm font-semibold" value={info.title || ""} onChange={(e) => onUpdate({ title: e.target.value })} />
        </Champ>
        <Champ libelle="Introduction">
          <textarea rows={3} className="input resize-y text-sm" value={info.description || ""} onChange={(e) => onUpdate({ description: e.target.value })} />
        </Champ>
      </Bloc>

      <Bloc titre="Accès à la page">
        {premiere ? (
          <p className="flex items-start gap-2 text-sm text-slate-600">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-orange-600" aria-hidden="true" />
            La première page s&apos;ouvre toujours : c&apos;est là que commence le formulaire.
          </p>
        ) : (
          <>
            <ConditionsEditor
              condition={info.show_if}
              questions={questionsAvant}
              onChange={(show_if) => onUpdate({ show_if })}
              intitule="Ouverte seulement si"
              libreAcces="Ouverte à toutes les personnes qui arrivent jusqu'ici."
            />
            {info.show_if?.rules?.length > 0 && (
              <NoteObligatoire>
                Les autres personnes passent directement à la page suivante : les questions de celle-ci, même obligatoires, ne leur sont pas demandées et rien n&apos;en est enregistré.
              </NoteObligatoire>
            )}
          </>
        )}
      </Bloc>

      {nbPages > 1 && (
        <div className="border-t border-slate-200 p-4 dark:border-slate-700">
          <button type="button" onClick={onSupprimer} className="btn w-full border-2 border-red-700 py-2 text-sm text-red-700 hover:bg-red-700 hover:text-white">
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            {premiere ? "Supprimer la page (ses questions passent à la suivante)" : "Supprimer la page (ses questions rejoignent la précédente)"}
          </button>
        </div>
      )}
    </div>
  );
}

/* ===== Présentation : l'accueil et la fin ===== */

export function PanneauPresentation({ editor, onDescription, onSettings, onFermer, Icon }) {
  return (
    <div>
      <EnTeteDePanneau Icon={Icon} surtitre="Formulaire" titre="Accueil et fin" onFermer={onFermer} />
      <Bloc titre="Accueil" aide="Le texte affiché sous le titre, avant la première question.">
        <RichTextEditor value={editor.description} onChange={onDescription} placeholder="Présentez le formulaire…" minHeight={90} />
      </Bloc>
      <Bloc titre="Envoi">
        <Champ libelle="Texte du bouton d'envoi">
          <input className="input text-sm" placeholder="Envoyer" value={editor.settings?.submit_label || ""} onChange={(e) => onSettings({ submit_label: e.target.value })} />
        </Champ>
        <Champ libelle="Message après l'envoi">
          <RichTextEditor value={editor.settings?.success_message || ""} onChange={(v) => onSettings({ success_message: v })} placeholder="Merci, votre réponse a été enregistrée." minHeight={70} />
        </Champ>
      </Bloc>
    </div>
  );
}

export { estSection };
