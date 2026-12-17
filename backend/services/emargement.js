/**
 * L'emargement par lien et QR code d'une activite est-il ouvert, et sinon
 * pourquoi ?
 *
 * Une seule regle, pour toutes les portes : la page publique /checkin, l'envoi
 * du formulaire, la fiche et la liste des activites. Quand chaque porte avait
 * sa version, la fiche montrait un QR code que la page publique refusait, et
 * l'envoi acceptait ce que l'affichage disait ferme.
 *
 * Dans l'ordre :
 *   1. fermee sur l'activite (emargement_ferme_manuellement) : fermee ;
 *   2. convention du partenaire fermee (partners.emargement_actif), sauf si
 *      ODC l'a ouverte pour cette activite (emargement_ouvert_par_odc) ;
 *   3. le formulaire se ferme a la fin du dernier jour de l'activite.
 *
 * Les requetes joignent l'activite sous l'alias « a » et son partenaire sous
 * l'alias « p » (LEFT JOIN : une activite sans partenaire n'est soumise a
 * aucune convention).
 */

const EMARGEMENT_ACTIF_SQL = `(
  (COALESCE(p.emargement_actif, TRUE) OR COALESCE(a.emargement_ouvert_par_odc, FALSE))
  AND NOT COALESCE(a.emargement_ferme_manuellement, FALSE)
)`;

/* 'fermee' | 'convention' | NULL — la date se juge a part, a l'heure du
   serveur. */
const EMARGEMENT_MOTIF_SQL = `(CASE
  WHEN COALESCE(a.emargement_ferme_manuellement, FALSE) THEN 'fermee'
  WHEN NOT COALESCE(p.emargement_actif, TRUE) AND NOT COALESCE(a.emargement_ouvert_par_odc, FALSE) THEN 'convention'
  ELSE NULL
END)`;

/* Ouvert jusqu'a 23 h 59 (UTC, l'heure de Dakar) du dernier jour. */
function ouvertALaDate(activityDate, dateFin, maintenant = new Date()) {
  const fin = dateFin || activityDate;
  if (!fin) return true;
  const deadline = new Date(fin);
  if (Number.isNaN(deadline.getTime())) return true;
  deadline.setUTCHours(23, 59, 59, 999);
  return maintenant <= deadline;
}

module.exports = { EMARGEMENT_ACTIF_SQL, EMARGEMENT_MOTIF_SQL, ouvertALaDate };
