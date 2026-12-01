/**
 * Une activité rejetée ne compte plus, jusqu'à sa validation.
 *
 * Quand un administrateur rejette une activité, ses bénéficiaires sortent de
 * tous les chiffres — tableau de bord, page Participants, fiche partenaire,
 * objectifs des coachs, budget. Ils y reviennent quand le partenaire a corrigé
 * l'activité ET qu'un administrateur l'a validée : corriger ne suffit pas,
 * l'activité corrigée attend la validation hors des chiffres.
 *
 * Comment on le lit sur l'activité (migrations/journalActivite.js) :
 *   - rejetée : reliability_status = 'rejetee' ;
 *   - corrigée, en attente : le partenaire l'a corrigée, elle est repassée
 *     « à vérifier », et validation_type garde la trace du rejet ('rejet') ;
 *   - validée : un administrateur l'a validée — validation_type est effacé,
 *     l'activité compte de nouveau.
 * Annuler la décision (« reset ») efface aussi le rejet : elle compte.
 *
 * Le signalement (le repère « à corriger ») ne retire rien des chiffres :
 * seul le rejet le fait.
 *
 * La colonne validation_type vient de la migration du journal : toute requête
 * qui utilise ces conditions doit avoir attendu journalPret().
 */

/* Rejetée, et pas encore revalidée par un administrateur.
   Chaque terme est un vrai booléen, jamais NULL : « NOT NULL » vaut NULL, et
   « comptee » aurait fait disparaître des chiffres toute activité sans
   statut ni type. */
function rejeteeEnAttente(alias = "a") {
  const statut = `COALESCE(${alias}.reliability_status, 'a_verifier')`;
  return `(${statut} <> 'validee'
    AND (COALESCE(${alias}.validation_type, '') = 'rejet'
         OR (${statut} = 'rejetee' AND ${alias}.validation_type IS NULL)))`;
}

/* L'activité compte dans les chiffres. */
function comptee(alias = "a") {
  return `NOT ${rejeteeEnAttente(alias)}`;
}

module.exports = { rejeteeEnAttente, comptee };
