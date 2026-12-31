/**
 * Tranche d'âge et statut, ramenés à quelques grandes catégories.
 *
 * Sur les listes, la tranche d'âge s'écrit de centaines de façons : « 18-25 »,
 * « 18-25 ans », « entre 18- 25 ans », un âge (« 22 »), une année de
 * naissance (« 1997 »), une date de naissance devenue un nombre en passant
 * par Excel (« 35731 »)… Le rapport détaillé en listait plus de quatre cents,
 * sur neuf pages. Le statut, pareil : « Étudiant », « Etudiant(e) »,
 * « Étudiant·es », « Particpant »…
 *
 * On classe ici chaque écriture dans une catégorie, au moment du rapport ;
 * rien n'est réécrit en base.
 *
 * Âge — les tranches du formulaire d'émargement :
 *  - un âge, une année ou une date de naissance donnent l'âge à l'année de
 *    l'activité ;
 *  - une tranche saisie (« 18-30 ») est classée selon son milieu (24 → 18-25) ;
 *  - « moins de X » va dans « Moins de 18 ans » si X ≤ 18 ; « X et plus »
 *    dans « Plus de 45 ans » si X ≥ 45 ;
 *  - le reste (« 25 ans plus », « 2026 », un texte) est « Âge imprécis ».
 *
 * Statut — cinq familles. Une écriture qui en cite plusieurs (« Entrepreneur,
 * Étudiant ») va dans la première trouvée, dans l'ordre de la liste. Les
 * valeurs qui ne sont pas un statut (« Participant », « pending »,
 * « Complet », « en ligne ») comptent comme « Non précisé ».
 */

const TRANCHES_AGE = [
  { cle: "moins18", libelle: "Moins de 18 ans" },
  { cle: "18-25", libelle: "18-25 ans" },
  { cle: "26-35", libelle: "26-35 ans" },
  { cle: "36-45", libelle: "36-45 ans" },
  { cle: "plus45", libelle: "Plus de 45 ans" },
  { cle: "imprecis", libelle: "Âge imprécis" },
  { cle: "", libelle: "Non renseigné" },
];

const CATEGORIES_STATUT = [
  { cle: "etudiants", libelle: "Élèves et étudiants" },
  { cle: "recherche", libelle: "En recherche d'emploi ou en reconversion" },
  { cle: "entrepreneurs", libelle: "Entrepreneurs, artisans et commerçants" },
  { cle: "professionnels", libelle: "Salariés et professionnels" },
  { cle: "autres", libelle: "Autres situations" },
  { cle: "", libelle: "Non précisé" },
];

const plier = (v) =>
  String(v ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

function trancheDeLAge(age) {
  if (!Number.isFinite(age) || age < 5 || age > 99) return "imprecis";
  if (age < 18) return "moins18";
  if (age <= 25) return "18-25";
  if (age <= 35) return "26-35";
  if (age <= 45) return "36-45";
  return "plus45";
}

/* Le jour 1 d'Excel est le 1er janvier 1900 ; son jour 0, le 30 décembre 1899. */
function anneeDuNumeroExcel(n) {
  return new Date(Date.UTC(1899, 11, 30) + n * 86400000).getUTCFullYear();
}

/**
 * La tranche d'une écriture saisie, pour une activité de l'année `annee`.
 * Rend une clé de TRANCHES_AGE.
 */
function trancheAge(valeur, annee) {
  const t = plier(valeur);
  if (!t || t === "non renseigne" || t === "non renseignee") return "";
  const anneeRef = Number(annee) || new Date().getFullYear();

  /* Un nombre seul : un âge, une année de naissance, ou une date Excel. */
  if (/^\d+$/.test(t)) {
    const n = Number(t);
    if (t.length <= 2) return trancheDeLAge(n);
    if (t.length === 4) return n >= 1920 && n <= anneeRef - 5 ? trancheDeLAge(anneeRef - n) : "imprecis";
    if (t.length === 5 && n >= 7000 && n <= 45000) return trancheDeLAge(anneeRef - anneeDuNumeroExcel(n));
    return "imprecis";
  }

  const sansAns = t.replace(/\bans?\b/g, " ").replace(/\s+/g, " ").trim();

  const moins = sansAns.match(/(?:moins de|<|inferieur a)\s*(\d{1,2})/);
  if (moins) return Number(moins[1]) <= 18 ? "moins18" : "imprecis";

  const plusAvant = sansAns.match(/(?:plus de|>|superieur a|au dela de)\s*(\d{1,2})/);
  const plusApres = sansAns.match(/(\d{1,2})\s*(?:et plus|et \+|\+|plus|et au dela)/);
  const plus = plusAvant || plusApres;
  if (plus) return Number(plus[1]) >= 45 ? "plus45" : "imprecis";

  const intervalle = sansAns.match(/(\d{1,2})\s*(?:-|–|—|a|à|et|\/)\s*(\d{1,2})/);
  if (intervalle) {
    const a = Number(intervalle[1]);
    const b = Number(intervalle[2]);
    return trancheDeLAge(Math.floor((Math.min(a, b) + Math.max(a, b)) / 2));
  }

  return "imprecis";
}

/* Dans l'ordre : la première famille reconnue l'emporte. */
const FAMILLES = [
  ["etudiants", /etudiant|eleve|apprenant|ecolier|lyceen|collegien|universit|stagiaire|bachelier|doctorant/],
  ["recherche", /recherche d.?emploi|sans.?emploi|demandeu[rs]e? d.?emploi|chomeu|reconversion|sans activite|inactif|inactive/],
  ["entrepreneurs", /entrepren|artisan|commer[cç]|agricult|eleveu|vendeu|freelance|independant|auto.?entre|cordonn|couturi|tailleu|coiffeu|pecheu/],
  ["professionnels", /salari|employ|professionn|enseign|agent|fonctionnaire|technicien|ingenieu|developpeu|cadre|conseill|electricien|mecanicien|macon|chauffeu|infirmi|medecin|comptable|formateu|formatrice|animat|journalist|militaire|policier|gestionnaire|assistant|directeu|directrice|manager|consultant|juriste|avocat|banquier|secretaire|ouvrier|menuisier|plombier|soudeu/],
];
const PAS_UN_STATUT = /^(participant|particpant|participante|participants|pending|complet|en ligne|presentiel|non renseigne|non renseignee|n\/a|na|aucun|-|\.)$/;

/** La famille d'une écriture du statut. Rend une clé de CATEGORIES_STATUT. */
function categorieStatut(valeur) {
  const t = plier(valeur);
  if (!t || PAS_UN_STATUT.test(t)) return "";
  for (const [cle, motif] of FAMILLES) if (motif.test(t)) return cle;
  /* « Participant, Professionnel » a déjà trouvé sa famille ; seul reste ici
     ce qui n'en cite aucune. */
  return t.split(/[,;/]/).every((m) => PAS_UN_STATUT.test(m.trim())) ? "" : "autres";
}

module.exports = {
  TRANCHES_AGE,
  CATEGORIES_STATUT,
  trancheAge,
  categorieStatut,
  plier,
};
