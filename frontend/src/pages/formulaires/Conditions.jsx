import { Plus, X, GitBranch, Flag, AlertTriangle } from "lucide-react";
import { CONDITION_OPERATORS, OPERATEURS_SANS_VALEUR, TYPES_A_OPTIONS } from "./constants";
import { FIN } from "./structure";

/* Les réponses possibles d'une question à choix, telles qu'elles seront
   comparées. Une case seule cochée vaut « Oui ». */
function reponsesPossibles(question) {
  if (!question) return null;
  if (question.type === "yes_no") return ["Oui", "Non"];
  if (question.type === "checkbox" && !(question.options || []).length) return ["Oui", "Non"];
  if (TYPES_A_OPTIONS.includes(question.type)) return (question.options || []).filter(Boolean);
  return null;
}

function typeDeSaisie(question) {
  if (["number", "scale", "rating"].includes(question?.type)) return "number";
  if (question?.type === "date") return "date";
  if (question?.type === "time") return "time";
  return "text";
}

/**
 * Les conditions d'accès d'une page, d'une section ou d'une question.
 *
 * Seules les questions placées avant peuvent être interrogées : une
 * condition se lit sur ce que la personne a déjà répondu.
 */
export function ConditionsEditor({ condition, questions, onChange, intitule, libreAcces }) {
  const regles = condition?.rules || [];
  const logique = condition?.logic === "OR" ? "OR" : "AND";

  const poser = (prochaines, prochaineLogique = logique) =>
    onChange(prochaines.length ? { logic: prochaineLogique, rules: prochaines } : null);
  const ajouter = () => poser([...regles, { key: questions[questions.length - 1]?.key || "", operator: "eq", value: "" }]);
  const modifier = (i, patch) => poser(regles.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const retirer = (i) => poser(regles.filter((_, j) => j !== i));

  if (!regles.length) {
    return (
      <div className="space-y-2">
        <p className="text-sm text-slate-600">{libreAcces}</p>
        {questions.length ? (
          <button type="button" onClick={ajouter} className="btn-secondary px-3 py-1.5 text-sm">
            <GitBranch className="h-4 w-4" aria-hidden="true" />
            Ajouter une condition
          </button>
        ) : (
          <p className="text-xs text-slate-500">
            Aucune question n&apos;est placée avant : ajoutez d&apos;abord la question qui décidera de l&apos;accès.
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-sm font-bold text-slate-900">{intitule}</p>
        {regles.length > 1 && (
          <div className="segment" role="group" aria-label="Combinaison des conditions">
            {[["AND", "toutes"], ["OR", "l'une d'elles"]].map(([valeur, libelle]) => (
              <button
                key={valeur}
                type="button"
                onClick={() => poser(regles, valeur)}
                className={`segment-bouton !py-1 !text-xs ${logique === valeur ? "segment-bouton-actif" : ""}`}
              >
                {libelle}
              </button>
            ))}
          </div>
        )}
      </div>

      <ol className="space-y-2">
        {regles.map((regle, i) => {
          const question = questions.find((q) => q.key === regle.key);
          const reponses = reponsesPossibles(question);
          const operateurs = reponses ? CONDITION_OPERATORS.filter((o) => o.choix) : CONDITION_OPERATORS;
          const sansValeur = OPERATEURS_SANS_VALEUR.includes(regle.operator);
          const introuvable = regle.key && !question;
          return (
            <li key={i} className="border-l-4 border-orange-500 bg-slate-50 p-2.5 dark:bg-slate-800/60">
              {i > 0 && (
                <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  {logique === "OR" ? "ou" : "et"}
                </p>
              )}
              <div className="space-y-1.5">
                <select
                  className="input py-1.5 text-sm"
                  aria-label="Question interrogée"
                  value={regle.key}
                  onChange={(e) => modifier(i, { key: e.target.value, value: "" })}
                >
                  <option value="">— Question —</option>
                  {introuvable && <option value={regle.key}>{regle.key} (placée après)</option>}
                  {questions.map((q) => (
                    <option key={q._id || q.key} value={q.key}>{q.label || q.key}</option>
                  ))}
                </select>
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                <select
                  className="input w-auto py-1.5 text-sm"
                  aria-label="Comparaison"
                  value={regle.operator}
                  onChange={(e) => modifier(i, { operator: e.target.value })}
                >
                  {operateurs.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
                {!sansValeur && (reponses ? (
                  <select
                    className="input min-w-[8rem] flex-1 py-1.5 text-sm"
                    aria-label="Réponse attendue"
                    value={regle.value}
                    onChange={(e) => modifier(i, { value: e.target.value })}
                  >
                    <option value="">— Réponse —</option>
                    {reponses.map((r) => <option key={r} value={r}>{r}</option>)}
                  </select>
                ) : (
                  <input
                    type={typeDeSaisie(question)}
                    className="input min-w-[6rem] flex-1 py-1.5 text-sm"
                    aria-label="Valeur attendue"
                    placeholder="Valeur"
                    value={regle.value}
                    onChange={(e) => modifier(i, { value: e.target.value })}
                  />
                ))}
                {sansValeur && <span className="flex-1" />}
                <button type="button" onClick={() => retirer(i)} className="icon-btn icon-btn-danger h-8 w-8" title="Retirer cette condition">
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
              {introuvable && (
                <p className="mt-1.5 flex items-center gap-1 text-xs font-semibold text-amber-700">
                  <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                  Cette question est placée après : déplacez-la plus haut, ou choisissez-en une autre.
                </p>
              )}
            </li>
          );
        })}
      </ol>

      <button type="button" onClick={ajouter} className="inline-flex items-center gap-1.5 text-sm font-bold text-orange-700 hover:underline dark:text-orange-400">
        <Plus className="h-4 w-4" aria-hidden="true" /> Ajouter une condition
      </button>
    </div>
  );
}

/**
 * Selon la réponse, continuer, sauter à une page plus loin, ou terminer.
 * Une ligne par réponse possible : on choisit où elle mène.
 */
export function SautsEditor({ question, pages, pageCourante, onChange }) {
  const reponses = reponsesPossibles(question) || [];
  const regles = question?.jump_rules || [];
  const destination = (reponse) => {
    const regle = regles.find((r) => String(r.value) === reponse);
    return regle ? String(regle.page) : "";
  };
  const choisir = (reponse, cible) => {
    const autres = regles.filter((r) => String(r.value) !== reponse);
    if (!cible) return onChange(autres);
    onChange([...autres, { value: reponse, page: cible === FIN ? FIN : Number(cible) }]);
  };
  const pagesSuivantes = pages.filter((p) => p > pageCourante);

  if (!reponses.length) {
    return <p className="text-sm text-slate-500">Ajoutez d&apos;abord les options de réponse.</p>;
  }

  return (
    <div className="space-y-2">
      <ul className="divide-y divide-slate-200 border border-slate-200 dark:divide-slate-700 dark:border-slate-700">
        {reponses.map((reponse) => {
          const cible = destination(reponse);
          return (
            <li key={reponse} className="flex flex-wrap items-center gap-2 px-3 py-2">
              <span className="min-w-0 flex-1 truncate text-sm font-semibold text-slate-900 dark:text-slate-100" title={reponse}>
                {reponse}
              </span>
              <select
                className={`input w-full py-1.5 text-sm sm:w-56 ${cible === FIN ? "!border-orange-500" : ""}`}
                aria-label={`Après la réponse ${reponse}`}
                value={cible}
                onChange={(e) => choisir(reponse, e.target.value)}
              >
                <option value="">Continuer normalement</option>
                {pagesSuivantes.map((p) => <option key={p} value={String(p)}>Aller à la page {p}</option>)}
                <option value={FIN}>Terminer : aller à l&apos;envoi</option>
              </select>
            </li>
          );
        })}
      </ul>
      {regles.some((r) => r.page === FIN) && (
        <p className="flex items-start gap-1.5 text-xs text-slate-600">
          <Flag className="mt-0.5 h-3.5 w-3.5 shrink-0 text-orange-600" aria-hidden="true" />
          Après cette réponse, les questions suivantes ne sont plus posées : la personne arrive directement au bouton d&apos;envoi.
        </p>
      )}
    </div>
  );
}
