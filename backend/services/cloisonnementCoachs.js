/**
 * Pour le moment, coachs et partenaires ne se voient pas.
 *
 * Un coach / formateur peut être rattaché à un partenaire : son travail compte
 * dans les chiffres de ce partenaire. Mais pour le moment :
 *   - le coach ne voit pas à quel partenaire il est rattaché, ni le nom d'un
 *     partenaire sur ses activités, ses participants, son tableau de bord ;
 *   - le partenaire ne voit pas ses coachs : ni leurs noms, ni la part de ses
 *     chiffres qui vient d'eux. Le travail de ses coachs reste compté dans ses
 *     bénéficiaires — il ne le voit simplement pas à part.
 * L'administrateur voit tout.
 *
 * Le masque est posé dans les réponses du serveur, pas seulement à l'écran :
 * ce que l'écran cache, l'API ne doit pas le donner.
 */

const COACHS_ET_PARTENAIRES_CLOISONNES = true;

const pourCoach = (role) => COACHS_ET_PARTENAIRES_CLOISONNES && role === "coach";
const pourPartenaire = (role) => COACHS_ET_PARTENAIRES_CLOISONNES && role === "partner";

/* Les noms qu'un rôle ne doit pas lire, quel que soit l'objet qui les porte. */
const CHAMPS_CACHES = {
  coach: ["partner_name", "partenaire", "coach_partner_id"],
  partner: ["coach_name", "coach"],
};

/**
 * Une copie de la ligne, sans ce que ce rôle ne doit pas voir. Les champs
 * absents de la ligne ne sont pas ajoutés.
 * @param {string} role  req.user.role (ou le rôle relu en base)
 */
function cloisonner(role, ligne) {
  if (!ligne || typeof ligne !== "object") return ligne;
  const champs = pourCoach(role) ? CHAMPS_CACHES.coach : pourPartenaire(role) ? CHAMPS_CACHES.partner : null;
  if (!champs) return ligne;
  const copie = { ...ligne };
  for (const c of champs) if (c in copie) copie[c] = null;
  return copie;
}

/* Ce que le partenaire lit à la place du nom d'un coach, là où le coach
   tient lieu de dispositif (répartitions du tableau de bord). */
const LIBELLE_COACHS = "Coachs / formateurs";

module.exports = { COACHS_ET_PARTENAIRES_CLOISONNES, pourCoach, pourPartenaire, cloisonner, LIBELLE_COACHS };
