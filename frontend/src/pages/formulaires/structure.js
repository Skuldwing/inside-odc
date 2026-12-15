/**
 * La structure d'un formulaire, vue de l'éditeur.
 *
 * Les questions sont rangées dans un seul tableau, chacune avec son numéro
 * de page. Une section n'est pas une boîte : c'est un titre (type
 * « separator ») posé dans ce tableau, et elle réunit les questions qui le
 * suivent sur la même page, jusqu'au titre suivant. Les questions placées
 * avant le premier titre d'une page forment une section sans titre.
 *
 * Ce choix garde intacts les formulaires existants : leurs anciens
 * « séparateurs » deviennent des sections, sans conversion.
 *
 * Toutes les fonctions ci-dessous rendent un nouveau tableau ; aucune ne
 * modifie celui qu'on leur donne.
 */
import { createField } from "./helpers";
import { CONDITION_OPERATORS, OPERATEURS_SANS_VALEUR } from "./constants";
import { FIN, numeroDePage } from "./parcours";

export { FIN, numeroDePage };

export const estSection = (champ) => champ?.type === "separator";

export function numerosDePage(champs) {
  const numeros = [...new Set(champs.map(numeroDePage))].sort((a, b) => a - b);
  return numeros.length ? numeros : [1];
}

/* Les sections d'une page, avec la position de chaque élément dans le
   tableau. La section sans titre n'apparaît que si elle a des questions. */
export function sectionsDeLaPage(champs, page) {
  const sections = [];
  let courante = { entete: null, index: -1, questions: [] };
  champs.forEach((champ, index) => {
    if (numeroDePage(champ) !== page) return;
    if (estSection(champ)) {
      if (courante.entete || courante.questions.length) sections.push(courante);
      courante = { entete: champ, index, questions: [] };
    } else {
      courante.questions.push({ champ, index });
    }
  });
  if (courante.entete || courante.questions.length) sections.push(courante);
  return sections;
}

/* L'ordre de lecture : les pages dans l'ordre, puis l'ordre du tableau. */
export function ordreDeLecture(champs) {
  return champs
    .map((champ, index) => ({ champ, index }))
    .sort((a, b) => numeroDePage(a.champ) - numeroDePage(b.champ) || a.index - b.index);
}

/* Les questions qu'une condition peut interroger : celles qui précèdent.
   Pour une page, toutes celles des pages d'avant ; pour une section ou une
   question, toutes celles qui viennent avant elle dans l'ordre de lecture. */
export function questionsAvant(champs, cible) {
  const lecture = ordreDeLecture(champs);
  if (cible?.page !== undefined && cible?.id === undefined) {
    return lecture.filter(({ champ }) => !estSection(champ) && numeroDePage(champ) < cible.page).map(({ champ }) => champ);
  }
  const position = lecture.findIndex(({ champ }) => champ._id === cible?.id);
  if (position < 0) return [];
  return lecture.slice(0, position).filter(({ champ }) => !estSection(champ)).map(({ champ }) => champ);
}

/* Où se termine une section : après sa dernière question, ou juste après son
   titre si elle est vide. Pour la section sans titre, avant le premier titre
   de la page. */
function indexDInsertion(champs, page, enteteId) {
  const sections = sectionsDeLaPage(champs, page);
  if (enteteId) {
    const section = sections.find((s) => s.entete?._id === enteteId);
    if (section) {
      const derniere = section.questions[section.questions.length - 1];
      return (derniere ? derniere.index : section.index) + 1;
    }
  }
  const sansTitre = sections.find((s) => !s.entete);
  if (sansTitre?.questions.length) return sansTitre.questions[sansTitre.questions.length - 1].index + 1;
  const premierTitre = sections.find((s) => s.entete);
  if (premierTitre) return premierTitre.index;
  return finDeLaPage(champs, page);
}

function finDeLaPage(champs, page) {
  let derniere = -1;
  champs.forEach((champ, index) => {
    if (numeroDePage(champ) === page) derniere = index;
  });
  return derniere >= 0 ? derniere + 1 : champs.length;
}

function inserer(champs, index, element) {
  const copie = [...champs];
  copie.splice(index, 0, element);
  return copie;
}

function cleLibre(champs, base) {
  const prises = new Set(champs.map((c) => c.key));
  let n = champs.length + 1;
  while (prises.has(`${base}_${n}`)) n += 1;
  return `${base}_${n}`;
}

export function ajouterQuestion(champs, type, page, enteteId = null) {
  /* « _nouvelle » : créée pendant cette séance d'édition, sa clé suivra son
     intitulé (Panneaux.jsx). Le serveur ne garde pas cette marque. */
  const question = { ...createField(type, champs.length + 1), page, key: cleLibre(champs, "champ"), _nouvelle: true };
  question.label = `Question ${champs.filter((c) => !estSection(c)).length + 1}`;
  if (type === "yes_no") question.options = ["Oui", "Non"];
  if (["select", "radio", "checkbox"].includes(type)) question.options = ["Option 1", "Option 2"];
  return { champs: inserer(champs, indexDInsertion(champs, page, enteteId), question), nouveau: question };
}

export function ajouterSection(champs, page) {
  const section = {
    ...createField("separator", champs.length + 1),
    page,
    key: cleLibre(champs, "sep"),
    label: "Nouvelle section",
  };
  return { champs: inserer(champs, finDeLaPage(champs, page), section), nouveau: section };
}

export function dupliquer(champs, id) {
  const index = champs.findIndex((c) => c._id === id);
  if (index < 0) return { champs, nouveau: null };
  const source = champs[index];
  const copie = {
    ...source,
    _id: `f_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    key: cleLibre(champs, estSection(source) ? "sep" : source.key || "champ"),
    label: `${source.label} (copie)`,
    jump_rules: [],
  };
  return { champs: inserer(champs, index + 1, copie), nouveau: copie };
}

/* Monter ou descendre une question d'un cran sur sa page. Passer au-dessus
   d'un titre fait entrer la question dans la section précédente. */
export function deplacerQuestion(champs, id, sens) {
  const index = champs.findIndex((c) => c._id === id);
  if (index < 0) return champs;
  const page = numeroDePage(champs[index]);
  let voisin = index + sens;
  while (voisin >= 0 && voisin < champs.length && numeroDePage(champs[voisin]) !== page) voisin += sens;
  if (voisin < 0 || voisin >= champs.length) return champs;
  const copie = [...champs];
  [copie[index], copie[voisin]] = [copie[voisin], copie[index]];
  return copie;
}

/* Une section se déplace d'un bloc, titre et questions ensemble, en
   échangeant sa place avec la section titrée voisine. Elle ne passe jamais
   au-dessus de la section sans titre : ses questions changeraient de
   section. */
export function deplacerSection(champs, enteteId, sens) {
  const enTete = champs.find((c) => c._id === enteteId);
  if (!enTete) return champs;
  const page = numeroDePage(enTete);
  /* Les places qu'occupe la page dans le tableau : on réordonne ses
     éléments entre eux, puis on les remet dans ces mêmes places. */
  const places = [];
  champs.forEach((c, i) => { if (numeroDePage(c) === page) places.push(i); });
  const blocs = [];
  for (const i of places) {
    const champ = champs[i];
    if (estSection(champ) || !blocs.length) blocs.push({ titre: estSection(champ) ? champ : null, elements: [champ] });
    else blocs[blocs.length - 1].elements.push(champ);
  }
  const position = blocs.findIndex((b) => b.titre?._id === enteteId);
  const voisin = position + sens;
  if (position < 0 || voisin < 0 || voisin >= blocs.length || !blocs[voisin].titre) return champs;
  [blocs[position], blocs[voisin]] = [blocs[voisin], blocs[position]];
  const ordonnes = blocs.flatMap((b) => b.elements);
  const copie = [...champs];
  places.forEach((place, k) => { copie[place] = ordonnes[k]; });
  return copie;
}

/* Supprimer une section : son titre seul (ses questions rejoignent la
   section du dessus), ou son titre et ses questions. */
export function supprimerSection(champs, enteteId, avecQuestions) {
  const enTete = champs.find((c) => c._id === enteteId);
  if (!enTete) return champs;
  if (!avecQuestions) return champs.filter((c) => c._id !== enteteId);
  const section = sectionsDeLaPage(champs, numeroDePage(enTete)).find((s) => s.entete?._id === enteteId);
  const ids = new Set([enteteId, ...(section?.questions || []).map((q) => q.champ._id)]);
  return champs.filter((c) => !ids.has(c._id));
}

/* Envoyer une question dans une autre section, ou sur une autre page (à la
   fin de sa section sans titre si l'on ne précise pas la section). */
export function deplacerVers(champs, id, page, enteteId = null) {
  const champ = champs.find((c) => c._id === id);
  if (!champ) return champs;
  const sans = champs.filter((c) => c._id !== id);
  const deplace = { ...champ, page };
  if (estSection(champ)) return inserer(sans, finDeLaPage(sans, page), deplace);
  return inserer(sans, indexDInsertion(sans, page, enteteId), deplace);
}

/* Une section change de page avec toutes ses questions ; elle se range à la
   fin de la page d'arrivée. */
export function deplacerSectionVersPage(champs, enteteId, page) {
  const enTete = champs.find((c) => c._id === enteteId);
  if (!enTete || numeroDePage(enTete) === page) return champs;
  const section = sectionsDeLaPage(champs, numeroDePage(enTete)).find((s) => s.entete?._id === enteteId);
  const ids = new Set([enteteId, ...(section?.questions || []).map((q) => q.champ._id)]);
  const bloc = champs.filter((c) => ids.has(c._id)).map((c) => ({ ...c, page }));
  const reste = champs.filter((c) => !ids.has(c._id));
  const fin = finDeLaPage(reste, page);
  return [...reste.slice(0, fin), ...bloc, ...reste.slice(fin)];
}

/* Les pages restent numérotées 1, 2, 3… sans trou : une page vidée de ses
   questions disparaît, les suivantes avancent d'un numéro, et les sauts
   comme les titres de page suivent. Un saut vers une page disparue mène à
   la suivante ; s'il n'y en a plus, à la fin. */
export function normaliserPages(champs, settings) {
  const existantes = [...new Set(champs.map(numeroDePage))].sort((a, b) => a - b);
  const nouveau = new Map(existantes.map((p, i) => [p, i + 1]));
  const sautsValides = champs.every((c) => (c.jump_rules || []).every((r) => r.page === FIN || nouveau.has(Number(r.page))));
  if (sautsValides && existantes.every((p, i) => p === i + 1)) {
    const pages = (settings?.pages || []).filter((p) => nouveau.has(Number(p.page)));
    return { champs, settings: pages.length === (settings?.pages || []).length ? settings : { ...settings, pages } };
  }
  const cible = (n) => {
    if (n === FIN) return FIN;
    const suivante = existantes.find((p) => p >= Number(n));
    return suivante ? nouveau.get(suivante) : FIN;
  };
  return {
    champs: champs.map((c) => ({
      ...c,
      page: nouveau.get(numeroDePage(c)),
      jump_rules: (c.jump_rules || []).map((r) => ({ ...r, page: cible(r.page) })),
    })),
    settings: {
      ...settings,
      pages: (settings?.pages || [])
        .filter((p) => nouveau.has(Number(p.page)))
        .map((p) => ({ ...p, page: nouveau.get(Number(p.page)) })),
    },
  };
}

/* ===== Pages ===== */

export function infoDePage(settings, page) {
  return (settings?.pages || []).find((p) => Number(p.page) === page) || { page, title: "", description: "", show_if: null };
}

export function majInfoDePage(settings, page, patch) {
  const pages = (settings?.pages || []).filter((p) => Number(p.page) !== page);
  const actuelle = infoDePage(settings, page);
  return { ...settings, pages: [...pages, { ...actuelle, ...patch, page }].sort((a, b) => a.page - b.page) };
}

export function ajouterPage(champs) {
  const page = Math.max(...numerosDePage(champs)) + 1;
  const question = { ...createField("text", champs.length + 1), page, key: cleLibre(champs, "champ"), _nouvelle: true };
  question.label = `Question ${champs.filter((c) => !estSection(c)).length + 1}`;
  return { champs: [...champs, question], page, nouveau: question };
}

/* Supprimer une page : ses questions rejoignent la page d'avant, les pages
   suivantes reculent d'un numéro, et les sauts et titres de page suivent. */
export function supprimerPage(champs, settings, page) {
  const decaler = (n) => (n > page ? n - 1 : n === page ? Math.max(1, page - 1) : n);
  const nouveauxChamps = champs.map((c) => ({
    ...c,
    page: decaler(numeroDePage(c)),
    jump_rules: (c.jump_rules || []).map((r) => (r.page === FIN ? r : { ...r, page: Number(r.page) > page ? Number(r.page) - 1 : Number(r.page) })),
  }));
  const pages = (settings?.pages || [])
    .filter((p) => Number(p.page) !== page)
    .map((p) => (Number(p.page) > page ? { ...p, page: Number(p.page) - 1 } : p));
  return { champs: nouveauxChamps, settings: { ...settings, pages } };
}

/* Quand la clé d'une question change, les conditions qui l'interrogent
   suivent : sans cela, elles pointeraient vers une question qui n'existe
   plus, et la page ou la section qu'elles gardent resterait fermée. */
export function renommerCle(champs, settings, ancienne, nouvelle) {
  if (!ancienne || ancienne === nouvelle) return { champs, settings };
  const renommer = (condition) =>
    condition?.rules
      ? { ...condition, rules: condition.rules.map((r) => (r.key === ancienne ? { ...r, key: nouvelle } : r)) }
      : condition;
  return {
    champs: champs.map((c) => ({ ...c, show_if: renommer(c.show_if) })),
    settings: { ...settings, pages: (settings?.pages || []).map((p) => ({ ...p, show_if: renommer(p.show_if) })) },
  };
}

/* ===== Lire une condition en français ===== */

export function resumeCondition(condition, champs) {
  const regles = (condition?.rules || []).filter((r) => r.key);
  if (!regles.length) return "";
  const libelle = (cle) => champs.find((c) => c.key === cle)?.label || cle;
  const phrases = regles.map((r) => {
    const op = CONDITION_OPERATORS.find((o) => o.value === r.operator)?.label || r.operator;
    const valeur = OPERATEURS_SANS_VALEUR.includes(r.operator) ? "" : ` « ${r.value} »`;
    return `${libelle(r.key)} ${op}${valeur}`;
  });
  return phrases.join(condition.logic === "OR" ? " ou " : " et ");
}

export function resumeSauts(champ) {
  return (champ?.jump_rules || [])
    .filter((r) => String(r.value || "").trim())
    .map((r) => `« ${r.value} » → ${r.page === FIN ? "fin du formulaire" : `page ${r.page}`}`)
    .join(" · ");
}

/* ===== Contrôles avant enregistrement ===== */

export function erreursDeStructure(champs, settings) {
  const erreurs = [];
  const lecture = ordreDeLecture(champs);
  const vues = new Set();
  const cles = new Set();
  const verifierCondition = (condition, nom, cible) => {
    for (const regle of condition?.rules || []) {
      if (!String(regle.key || "").trim()) {
        erreurs.push({ message: `${nom} : choisissez la question interrogée par la condition.`, cible });
        return;
      }
      if (!vues.has(regle.key)) {
        erreurs.push({ message: `${nom} : la condition doit porter sur une question placée avant.`, cible });
        return;
      }
      if (!OPERATEURS_SANS_VALEUR.includes(regle.operator) && !String(regle.value ?? "").trim()) {
        erreurs.push({ message: `${nom} : indiquez la valeur attendue par la condition.`, cible });
        return;
      }
    }
  };

  let pageCourante = null;
  for (const { champ } of lecture) {
    const page = numeroDePage(champ);
    if (page !== pageCourante) {
      pageCourante = page;
      if (lecture[0] && page !== numeroDePage(lecture[0].champ)) {
        verifierCondition(infoDePage(settings, page).show_if, `Page ${page}`, { page });
      }
    }
    const nom = estSection(champ) ? `Section « ${champ.label || "sans titre"} »` : `Question « ${champ.label || "sans titre"} »`;
    const cible = { id: champ._id, page };
    if (!String(champ.label || "").trim()) erreurs.push({ message: `${estSection(champ) ? "Une section" : "Une question"} de la page ${page} n'a pas de titre.`, cible });
    verifierCondition(champ.show_if, nom, cible);
    if (estSection(champ)) continue;
    const cle = String(champ.key || "").trim();
    if (!cle) erreurs.push({ message: `${nom} : la clé est requise.`, cible });
    else if (cles.has(cle)) erreurs.push({ message: `${nom} : la clé « ${cle} » est déjà prise.`, cible });
    cles.add(cle);
    if (["select", "radio", "checkbox"].includes(champ.type) && !(champ.options || []).filter(Boolean).length) {
      erreurs.push({ message: `${nom} : ajoutez au moins une option.`, cible });
    }
    for (const saut of champ.jump_rules || []) {
      if (!String(saut.value || "").trim()) erreurs.push({ message: `${nom} : choisissez la réponse qui déclenche le saut.`, cible });
      else if (saut.page !== FIN && !(Number(saut.page) > page)) erreurs.push({ message: `${nom} : un saut ne peut mener qu'à une page plus loin, ou à la fin.`, cible });
    }
    vues.add(cle);
  }
  if (!champs.some((c) => !estSection(c))) erreurs.push({ message: "Ajoutez au moins une question." });
  return erreurs;
}
