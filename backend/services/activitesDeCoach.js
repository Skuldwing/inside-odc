/**
 * Un partenaire ne voit pas les activités animées par un coach / formateur.
 *
 * Les activités d'un coach n'ont en principe pas de partenaire : le
 * partenaire n'en connaît que les chiffres retenus (GET /dashboard/coachs).
 * Mais un administrateur peut poser sur une même activité un partenaire ET un
 * coach : elle apparaissait alors dans la liste du partenaire, avec
 * « Formateur : … », et il pouvait l'ouvrir et la modifier.
 *
 * Pour le moment, ces activités sont retirées de tout ce que le partenaire
 * voit de ses activités : sa liste (et son calendrier), la recherche, la
 * fiche. Les chiffres ne changent pas : elles restent comptées pour lui
 * comme travail de coach (tableau de bord, fiche partenaire).
 *
 * Pour les lui rendre : passer PARTENAIRE_VOIT_ACTIVITES_DE_COACH à true.
 */
const PARTENAIRE_VOIT_ACTIVITES_DE_COACH = false;

/* Cette activité, prise sur la ligne de la base, est-elle cachée au partenaire ? */
function cacheeAuPartenaire(activite) {
  if (PARTENAIRE_VOIT_ACTIVITES_DE_COACH) return false;
  return activite?.coach_id != null;
}

/* La même règle, en SQL : à ajouter au filtre d'un partenaire. */
function sansActivitesDeCoach(alias = "a") {
  return PARTENAIRE_VOIT_ACTIVITES_DE_COACH ? "" : ` AND ${alias}.coach_id IS NULL`;
}

module.exports = { PARTENAIRE_VOIT_ACTIVITES_DE_COACH, cacheeAuPartenaire, sansActivitesDeCoach };
