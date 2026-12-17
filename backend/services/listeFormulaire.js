const XLSX = require("xlsx");

/**
 * Les réponses d'un formulaire, mises au format des listes de la plateforme.
 *
 * Une liste de présences importée a des colonnes connues : Nom, Prénom,
 * Genre, Tranche d'âge, Email, Téléphone, Statut, Structure. Un formulaire a
 * les siennes, qui s'appellent comme la personne qui l'a écrit a voulu :
 * « Votre nom », « Numéro WhatsApp », « Vous êtes… ». La correspondance dit
 * quelle question remplit quelle colonne. La plateforme en propose une, à
 * partir des intitulés, et l'administrateur la corrige.
 *
 * Ce module ne lit ni n'écrit la base : il transforme. Les réponses ainsi
 * converties passent ensuite par l'import ordinaire, celui des fichiers
 * Excel — mêmes règles, même revue des doublons.
 */

/* Les colonnes de la liste, dans l'ordre du modèle de liste de présences
   (services/modeleListePresence.js). « entete » est l'intitulé du fichier
   produit : celui que l'import reconnaît. « Nom complet » n'a pas de colonne
   à lui : il est coupé en nom et prénom, comme à l'import. */
const COLONNES_LISTE = [
  { champ: "nom", libelle: "Nom", entete: "Nom" },
  { champ: "prenom", libelle: "Prénom", entete: "Prenom" },
  { champ: "nom_complet", libelle: "Nom complet", aide: "si le nom et le prénom sont demandés dans une seule question", entete: null },
  { champ: "genre", libelle: "Genre", entete: "Genre" },
  { champ: "tranche_age", libelle: "Tranche d'âge", aide: "un âge en chiffres est rangé dans sa tranche", entete: "Tranche_age" },
  { champ: "email", libelle: "Email", entete: "Email" },
  { champ: "telephone", libelle: "Téléphone", entete: "Telephone" },
  { champ: "statut", libelle: "Statut", entete: "Statut" },
  { champ: "structure", libelle: "Structure", entete: "Structure" },
];
const CHAMPS = new Set(COLONNES_LISTE.map((c) => c.champ));

/* Les questions auxquelles on répond : tout sauf les titres de section. */
function questionsDu(fields) {
  return (Array.isArray(fields) ? fields : [])
    .filter((f) => f && f.type !== "separator" && String(f.key || "").trim())
    .map((f) => ({ key: String(f.key), label: String(f.label || f.key), type: f.type }));
}

/* « Votre nom » → « nom » ; « Quel est votre numéro de téléphone ? » →
   « numéro de téléphone ». Les intitulés de formulaire sont des phrases ;
   ceux d'une liste, des mots. */
const AMORCES = /^(quel(le)?s?_(est|sont)_)?(votre|vos|ton|ta|tes|son|sa|ses|indiquez|entrez|saisissez|renseignez|precisez)(_(votre|vos|ton|ta|tes))?_/;

function devinerChamp(question, resolveField, normalizeKey) {
  if (question.type === "email") return "email";
  if (question.type === "phone") return "telephone";
  const essais = [question.label, question.key];
  for (const brut of essais) {
    const cle = normalizeKey(brut);
    for (const candidat of [cle, cle.replace(AMORCES, "")]) {
      const champ = resolveField(candidat);
      if (champ && CHAMPS.has(champ)) return champ;
    }
  }
  /* « École / Université », « Entreprise ou structure » : deux libellés en
     un. Retenu seulement si chaque partie désigne la même colonne — « Nom /
     Prénom » ne devient ni l'un ni l'autre. */
  const parties = String(question.label || "")
    .split(/\s*(?:\/|,|\bou\b)\s*/i)
    .map((p) => normalizeKey(p).replace(AMORCES, ""))
    .filter(Boolean);
  if (parties.length > 1) {
    const champs = parties.map((p) => resolveField(p));
    if (champs[0] && CHAMPS.has(champs[0]) && champs.every((c) => c === champs[0])) return champs[0];
  }
  return null;
}

/**
 * La correspondance que la plateforme propose : pour chaque colonne de la
 * liste, la première question qui lui ressemble.
 */
function correspondanceProposee(questions, { resolveField, normalizeKey }) {
  const c = {};
  for (const q of questions) {
    const champ = devinerChamp(q, resolveField, normalizeKey);
    if (champ && !c[champ]) c[champ] = q.key;
  }
  /* Nom et prénom séparés : le nom complet n'apporterait rien. */
  if (c.nom && c.prenom) delete c.nom_complet;
  return c;
}

/* Ne garde que des colonnes connues, chacune vers une question qui existe. */
function correspondanceValide(brut, questions) {
  const cles = new Set(questions.map((q) => q.key));
  const c = {};
  if (!brut || typeof brut !== "object") return c;
  for (const [champ, cle] of Object.entries(brut)) {
    if (CHAMPS.has(champ) && typeof cle === "string" && cles.has(cle)) c[champ] = cle;
  }
  return c;
}

/* Une réponse en texte : une case à cocher multiple donne « A, B », un
   oui/non « Oui ». */
function enTexte(v) {
  if (v === undefined || v === null) return null;
  if (Array.isArray(v)) {
    const t = v.map((x) => String(x ?? "").trim()).filter(Boolean).join(", ");
    return t || null;
  }
  if (typeof v === "boolean") return v ? "Oui" : "Non";
  const t = String(v).trim();
  return t || null;
}

/* Un âge en chiffres rangé dans les tranches du modèle de liste. Tout le
   reste (« 18-25 », « Plus de 35 ans ») passe tel quel. */
function trancheAge(v) {
  const t = enTexte(v);
  if (!t || !/^\d{1,3}$/.test(t)) return t;
  const a = Number(t);
  if (a < 6 || a > 110) return t;
  if (a <= 12) return "6-12";
  if (a <= 17) return "13-17";
  if (a <= 25) return "18-25";
  if (a <= 35) return "26-35";
  if (a <= 45) return "36-45";
  if (a <= 60) return "46-60";
  return "60+";
}

function valeurDe(values, cle) {
  if (!values || typeof values !== "object") return undefined;
  if (Object.prototype.hasOwnProperty.call(values, cle)) return values[cle];
  const n = String(cle).toLowerCase();
  for (const [k, v] of Object.entries(values)) if (String(k).toLowerCase() === n) return v;
  return undefined;
}

/**
 * Les lignes de la liste, une par réponse, dans l'ordre des réponses.
 *
 * Chaque ligne porte le numéro qu'elle aurait dans le fichier produit
 * (ligne 1 : les intitulés) : c'est par lui que la revue des doublons la
 * désigne, et par lui qu'on la retrouve dans le fichier téléchargé.
 */
function lignesConformes(reponses, correspondance) {
  return reponses.map((r, i) => {
    const ligne = {};
    for (const [champ, cle] of Object.entries(correspondance)) {
      const v = valeurDe(r.values, cle);
      ligne[champ] = champ === "tranche_age" ? trancheAge(v) : enTexte(v);
    }
    Object.defineProperty(ligne, "__ligneExcel", { value: i + 2, enumerable: false });
    Object.defineProperty(ligne, "__reponse", { value: r.id, enumerable: false });
    return ligne;
  });
}

/* Une ligne telle qu'elle s'écrit dans le fichier : nom et prénom séparés,
   genre en H ou F quand on le reconnaît. */
function ligneDuFichier(ligne, { parseParticipantFromMapped, normalizeGender }) {
  const p = parseParticipantFromMapped(ligne);
  return {
    Nom: p.nom || "",
    Prenom: p.prenom || "",
    Genre: normalizeGender(p.genre) || p.genre || "",
    Tranche_age: p.ageRange || "",
    Email: p.email || "",
    Telephone: p.telephone || "",
    Statut: p.statut || "",
    Structure: p.structure || "",
  };
}

/* Le fichier de la liste, aux intitulés du modèle : il repasse tel quel par
   l'import d'une activité si on préfère le corriger dans Excel. */
function classeurConforme(lignes, outils) {
  const entetes = COLONNES_LISTE.filter((c) => c.entete).map((c) => c.entete);
  const donnees = lignes.map((l) => ligneDuFichier(l, outils));
  const feuille = XLSX.utils.json_to_sheet(donnees, { header: entetes });
  feuille["!cols"] = entetes.map((e) => ({ wch: e === "Email" || e === "Structure" ? 30 : 18 }));
  const classeur = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(classeur, feuille, "Liste");
  return XLSX.write(classeur, { type: "buffer", bookType: "xlsx" });
}

module.exports = {
  COLONNES_LISTE,
  questionsDu,
  correspondanceProposee,
  correspondanceValide,
  lignesConformes,
  ligneDuFichier,
  classeurConforme,
  trancheAge,
};
