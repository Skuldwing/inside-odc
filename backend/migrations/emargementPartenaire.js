const pool = require("../db");

/**
 * Emargement par lien et QR code, autorise partenaire par partenaire.
 *
 * Le formulaire ouvert par lien ou QR code est public : quiconque possede
 * l'adresse peut s'inscrire a l'activite. C'est ce qui en fait la commodite —
 * on projette le code, la salle s'inscrit — et c'est aussi ce qui fait qu'un
 * partenaire peut ne pas en vouloir : une liste de presence qui engage son
 * nom, ou des beneficiaires dont il ne souhaite pas que les coordonnees
 * transitent par un formulaire ouvert.
 *
 * Le reglage vit sur le partenaire, pas sur l'activite : c'est une decision
 * de convention, prise une fois, pas un choix a refaire a chaque seance.
 *
 * Par defaut a TRUE : la plateforme fonctionne ainsi depuis le debut, et une
 * migration qui fermerait l'emargement partout casserait les activites en
 * cours sans que personne l'ait demande.
 *
 * Deux reglages vivent en revanche sur l'activite :
 *   emargement_ferme_manuellement  fermee pour cette seance, quel que soit
 *                                  le partenaire (son responsable, ou ODC) ;
 *   emargement_ouvert_par_odc      ouverte pour cette seance par un
 *                                  administrateur, alors que la convention du
 *                                  partenaire la ferme — une formation en
 *                                  ligne, ou la liste n'a pas d'autre moyen
 *                                  d'exister. Le partenaire, lui, ne peut pas
 *                                  passer outre sa propre convention.
 */
async function ensureEmargementPartenaire() {
  await pool.query(
    `ALTER TABLE partners
       ADD COLUMN IF NOT EXISTS emargement_actif BOOLEAN NOT NULL DEFAULT TRUE`
  );
  await pool.query(
    `ALTER TABLE activities
       ADD COLUMN IF NOT EXISTS emargement_ferme_manuellement BOOLEAN DEFAULT FALSE`
  );
  await pool.query(
    `ALTER TABLE activities
       ADD COLUMN IF NOT EXISTS emargement_ouvert_par_odc BOOLEAN NOT NULL DEFAULT FALSE`
  );
}

/* Les colonnes doivent exister avant la premiere lecture : les routes
   l'attendent, le demarrage ne fait que la lancer. Un echec se retente a la
   requete suivante. */
let pret = null;
function emargementPret() {
  if (!pret) {
    pret = ensureEmargementPartenaire().catch((e) => {
      pret = null;
      throw e;
    });
  }
  return pret;
}

module.exports = { ensureEmargementPartenaire, emargementPret };
