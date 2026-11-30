/**
 * Écrire et lire le journal d'une activité (migrations/journalActivite.js).
 *
 * Deux règles que tout le reste suit.
 *
 * 1. Le commentaire d'ODC ne s'efface pas. Un partenaire ne peut ni le retirer
 *    ni « renvoyer » l'activité pour s'en débarrasser : il la corrige, et
 *    c'est sa correction qui la remet en attente de validation. Le
 *    commentaire reste lisible — sur sa fiche, et dans l'historique.
 *
 * 2. Ce qui change est noté. Chaque modification d'une activité — ses champs,
 *    sa liste, son rapport, ses photos — laisse une ligne : qui, quand, quoi,
 *    avant et après quand on le sait. L'administrateur qui revoit une
 *    activité corrigée lit ce qui a été fait.
 */

const pool = require("../db");
const { journalPret } = require("../migrations/journalActivite");

function auteurDe(req) {
  return {
    id: req?.user?.id ?? null,
    role: req?.user?.role ?? null,
    nom: req?.user?.full_name || req?.user?.email || null,
  };
}

/* Le nom complet, s'il n'est pas dans le jeton. */
async function nomAuteur(req) {
  const a = auteurDe(req);
  if (a.nom || !a.id) return a;
  try {
    const { rows } = await pool.query("SELECT full_name, email FROM users WHERE id = $1", [a.id]);
    return { ...a, nom: rows[0]?.full_name || rows[0]?.email || null };
  } catch {
    return a;
  }
}

/**
 * Ajoute une ligne au journal.
 * @param {object} e { activityId, type, commentaire, details, statutAvant, statutApres }
 */
async function consigner(req, e, client = pool) {
  await journalPret();
  const auteur = await nomAuteur(req);
  await client.query(
    `INSERT INTO activite_journal
       (activity_id, type, auteur_id, auteur_nom, auteur_role, commentaire, details, statut_avant, statut_apres)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9)`,
    [
      e.activityId, e.type, auteur.id, auteur.nom, auteur.role,
      e.commentaire || null, JSON.stringify(e.details || {}),
      e.statutAvant || null, e.statutApres || null,
    ]
  );
}

/**
 * Une modification de l'activité vient d'aboutir.
 *
 * Toujours notée. Et si c'est le partenaire (ou le coach) qui corrige une
 * activité rejetée ou signalée par ODC, elle repasse en attente de
 * validation : du rouge à l'orange. Le commentaire d'ODC reste en place.
 *
 * @param {object} quoi { resume, details } — « liste importée », champs
 *   modifiés avec leur valeur d'avant et d'après…
 */
async function apresModification(req, activityId, quoi = {}) {
  const id = Number(activityId);
  if (!Number.isInteger(id)) return null;
  await journalPret();
  const { rows } = await pool.query(
    "SELECT id, reliability_status, validation_type FROM activities WHERE id = $1",
    [id]
  );
  const activite = rows[0];
  if (!activite) return null;

  const parAdmin = req?.user?.role === "admin";
  const aCorriger = activite.reliability_status === "rejetee";

  if (aCorriger && !parAdmin) {
    await pool.query(
      `UPDATE activities
          SET reliability_status = 'a_verifier',
              reliability_manual_override = FALSE,
              validation_origine = 'corrigee',
              corrigee_le = NOW()
        WHERE id = $1`,
      [id]
    );
    await consigner(req, {
      activityId: id,
      type: "correction",
      commentaire: quoi.resume || null,
      details: quoi.details || {},
      statutAvant: "rejetee",
      statutApres: "a_verifier",
    });
    return { corrigee: true };
  }

  await consigner(req, {
    activityId: id,
    type: "modification",
    commentaire: quoi.resume || null,
    details: quoi.details || {},
    statutAvant: activite.reliability_status,
    statutApres: activite.reliability_status,
  });
  return { corrigee: false };
}

async function lireJournal(activityId) {
  await journalPret();
  const { rows } = await pool.query(
    `SELECT id, type, auteur_nom, auteur_role, commentaire, details, statut_avant, statut_apres, cree_le
       FROM activite_journal
      WHERE activity_id = $1
      ORDER BY cree_le DESC, id DESC
      LIMIT 500`,
    [activityId]
  );
  return rows;
}

module.exports = { consigner, apresModification, lireJournal };
