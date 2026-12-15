/**
 * Le parcours d'une personne dans un formulaire.
 *
 * Un formulaire est fait de pages ; une page, de sections ; une section,
 * de questions. Chacun des trois peut porter des conditions d'accès, et une
 * réponse peut faire sauter à une page plus loin, ou directement à la fin.
 *
 * Ce module dit, pour un jeu de réponses donné, ce que la personne voit
 * réellement. Ce qu'elle ne voit pas n'existe pas pour elle : une question
 * obligatoire d'une page ou d'une section dont elle ne remplit pas les
 * conditions ne lui est jamais demandée, et ce qu'elle y aurait saisi
 * avant de changer d'avis n'est pas enregistré.
 *
 * LES RÈGLES
 *
 *   — Les questions sont lues dans l'ordre : pages croissantes, puis l'ordre
 *     du formulaire. Une section commence à son titre (un élément de type
 *     « separator ») et court jusqu'au titre suivant ou à la fin de la page ;
 *     les questions placées avant le premier titre forment une section sans
 *     titre.
 *   — Une page n'est ouverte que si ses conditions sont remplies (la
 *     première page l'est toujours) ; une section, de même ; une question,
 *     de même.
 *   — Une condition se lit sur les réponses données plus haut dans le
 *     parcours. La réponse à une question que la personne n'a pas vue compte
 *     pour vide.
 *   — Un saut vers une page vaut à la fin de la page en cours, et seulement
 *     vers l'avant : les pages sautées sont fermées. Le premier saut
 *     rencontré sur la page décide.
 *   — Un saut vers la fin termine le formulaire à cette question : tout ce
 *     qui suit — le reste de la page et les pages suivantes — est fermé, et
 *     la personne n'a plus qu'à envoyer.
 *
 * Le même code tourne dans le navigateur (frontend/src/pages/formulaires/
 * parcours.js), pour afficher, et ici, pour valider ce qui arrive : le
 * serveur ne fait pas confiance à ce que le navigateur a décidé de montrer.
 * Les deux fichiers doivent rester identiques au mot près, hors la façon
 * d'exporter.
 */

const FIN = "fin";

function numeroDePage(champ) {
  const n = Number(champ?.page);
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : 1;
}

function texte(valeur) {
  return String(valeur ?? "").trim();
}

function estVide(valeur) {
  if (valeur === undefined || valeur === null || valeur === false) return true;
  if (Array.isArray(valeur)) return valeur.length === 0;
  return texte(valeur) === "";
}

/* Une case seule cochée vaut « Oui » ; décochée, « Non ». */
function enTexte(valeur) {
  if (valeur === true) return "Oui";
  if (valeur === false) return "Non";
  return texte(valeur);
}

const DATE = /^\d{4}-\d{2}-\d{2}/;

function comparer(source, cible) {
  if (DATE.test(source) && DATE.test(cible)) return source < cible ? -1 : source > cible ? 1 : 0;
  const a = Number(source.replace(",", "."));
  const b = Number(cible.replace(",", "."));
  if (source === "" || cible === "" || !Number.isFinite(a) || !Number.isFinite(b)) return null;
  return a < b ? -1 : a > b ? 1 : 0;
}

function regleRespectee(regle, valeurs) {
  if (!regle || !regle.key) return true;
  const brut = valeurs ? valeurs[regle.key] : undefined;
  const op = regle.operator || "eq";
  if (op === "is_empty") return estVide(brut);
  if (op === "is_not_empty") return !estVide(brut);

  const cible = texte(regle.value).toLowerCase();

  if (Array.isArray(brut)) {
    const liste = brut.map((v) => enTexte(v).toLowerCase());
    if (op === "eq") return liste.includes(cible);
    if (op === "neq") return !liste.includes(cible);
    if (op === "contains") return liste.some((v) => v.includes(cible));
    return false;
  }

  const source = enTexte(brut).toLowerCase();
  switch (op) {
    case "eq": return source === cible;
    case "neq": return source !== cible;
    case "contains": return source.includes(cible);
    case "starts_with": return source.startsWith(cible);
    case "ends_with": return source.endsWith(cible);
    case "gt": { const c = comparer(source, cible); return c !== null && c > 0; }
    case "lt": { const c = comparer(source, cible); return c !== null && c < 0; }
    case "gte": { const c = comparer(source, cible); return c !== null && c >= 0; }
    case "lte": { const c = comparer(source, cible); return c !== null && c <= 0; }
    default: return false;
  }
}

/* { logic: "AND" | "OR", rules: [...] }, ou l'ancien format à une règle. */
function conditionRemplie(condition, valeurs) {
  if (!condition || typeof condition !== "object") return true;
  if (Array.isArray(condition.rules)) {
    const regles = condition.rules.filter((r) => r && r.key);
    if (!regles.length) return true;
    return condition.logic === "OR"
      ? regles.some((r) => regleRespectee(r, valeurs))
      : regles.every((r) => regleRespectee(r, valeurs));
  }
  if (condition.key) return regleRespectee(condition, valeurs);
  return true;
}

/* La destination d'un saut : un numéro de page, FIN, ou null. */
function cibleDeSaut(champ, valeur) {
  const regles = Array.isArray(champ?.jump_rules) ? champ.jump_rules : [];
  if (!regles.length || estVide(valeur)) return null;
  const donnees = (Array.isArray(valeur) ? valeur : [valeur]).map((v) => enTexte(v).toLowerCase());
  for (const regle of regles) {
    if (!regle) continue;
    if (!donnees.includes(texte(regle.value).toLowerCase())) continue;
    if (regle.page === FIN) return FIN;
    const page = Math.floor(Number(regle.page));
    if (Number.isFinite(page) && page >= 1) return page;
  }
  return null;
}

/* Pages → sections → questions, dans l'ordre de lecture. */
function structurer(champs, pagesInfo) {
  const liste = (Array.isArray(champs) ? champs : []).filter((c) => c && typeof c === "object");
  const numeros = [...new Set(liste.map(numeroDePage))].sort((a, b) => a - b);
  const infos = new Map(
    (Array.isArray(pagesInfo) ? pagesInfo : [])
      .filter((p) => p && typeof p === "object")
      .map((p) => [Math.floor(Number(p.page)), p])
  );
  return numeros.map((numero) => {
    const sections = [];
    let courante = { entete: null, champs: [] };
    for (const champ of liste) {
      if (numeroDePage(champ) !== numero) continue;
      if (champ.type === "separator") {
        if (courante.entete || courante.champs.length) sections.push(courante);
        courante = { entete: champ, champs: [] };
      } else {
        courante.champs.push(champ);
      }
    }
    if (courante.entete || courante.champs.length) sections.push(courante);
    return { numero, info: infos.get(numero) || null, sections };
  });
}

/**
 * Ce que voit la personne.
 *
 * @returns {{
 *   chemin: Array<{ numero, info, sections: Array<{ entete, champs }> }>,
 *   actifs: Set<string>,
 *   fin: boolean,
 * }}
 *   `chemin` : les pages affichées, dans l'ordre, avec leurs sections et
 *   questions visibles ; `actifs` : les clés des questions posées ; `fin` :
 *   vrai si une réponse a fait sauter à la fin.
 */
function parcourir(champs, pagesInfo, valeurs) {
  const pages = structurer(champs, pagesInfo);
  const vue = { ...(valeurs && typeof valeurs === "object" ? valeurs : {}) };
  const actifs = new Set();
  const chemin = [];
  let fin = false;

  const fermer = (page) => {
    for (const section of page.sections) {
      for (const champ of section.champs) vue[champ.key] = undefined;
    }
  };

  let i = 0;
  while (i < pages.length) {
    const page = pages[i];
    if (fin || (i > 0 && !conditionRemplie(page.info?.show_if, vue))) {
      fermer(page);
      i += 1;
      continue;
    }

    const affichage = { numero: page.numero, info: page.info, sections: [] };
    let saut = null;

    for (const section of page.sections) {
      const ouverte = !fin && (!section.entete || conditionRemplie(section.entete.show_if, vue));
      const visibles = [];
      for (const champ of section.champs) {
        const actif = ouverte && !fin && conditionRemplie(champ.show_if, vue);
        if (!actif) {
          vue[champ.key] = undefined;
          continue;
        }
        visibles.push(champ);
        actifs.add(champ.key);
        const cible = cibleDeSaut(champ, vue[champ.key]);
        if (cible === FIN) fin = true;
        else if (cible && !saut && cible > page.numero) saut = cible;
      }
      if (ouverte && (visibles.length || !section.champs.length)) {
        affichage.sections.push({ entete: section.entete, champs: visibles });
      }
    }

    if (affichage.sections.length) chemin.push(affichage);

    i += 1;
    if (!fin && saut) {
      while (i < pages.length && pages[i].numero < saut) {
        fermer(pages[i]);
        i += 1;
      }
    }
  }

  return { chemin, actifs, fin };
}

/* Une question obligatoire est-elle sans réponse ? */
function reponseManquante(champ, valeur) {
  if (!champ?.required || champ.type === "separator") return false;
  const multiple = champ.type === "checkbox" && Array.isArray(champ.options) && champ.options.length > 0;
  if (multiple) return !Array.isArray(valeur) || valeur.length === 0;
  if (champ.type === "checkbox") return valeur !== true;
  return estVide(valeur);
}

/* Les questions obligatoires posées et restées sans réponse. */
function champsManquants(parcours, valeurs, numeroPage = null) {
  const manquants = [];
  for (const page of parcours.chemin) {
    if (numeroPage !== null && page.numero !== numeroPage) continue;
    for (const section of page.sections) {
      for (const champ of section.champs) {
        if (reponseManquante(champ, valeurs ? valeurs[champ.key] : undefined)) manquants.push(champ);
      }
    }
  }
  return manquants;
}

/* Les seules réponses à enregistrer : celles des questions posées. */
function reponsesRetenues(parcours, valeurs) {
  const retenues = {};
  for (const cle of parcours.actifs) {
    if (valeurs && Object.prototype.hasOwnProperty.call(valeurs, cle)) retenues[cle] = valeurs[cle];
  }
  return retenues;
}

module.exports = {
  FIN,
  numeroDePage,
  regleRespectee,
  conditionRemplie,
  cibleDeSaut,
  structurer,
  parcourir,
  reponseManquante,
  champsManquants,
  reponsesRetenues,
};
