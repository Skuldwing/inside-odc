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
    "SELECT id, reliability_status, needs_attention FROM activities WHERE id = $1",
    [id]
  );
  const activite = rows[0];
  if (!activite) return null;

  const parAdmin = req?.user?.role === "admin";
  /* À corriger : rejetée, ou signalée (le repère rouge). */
  const aCorriger = activite.reliability_status === "rejetee" || activite.needs_attention === true;

  if (aCorriger && !parAdmin) {
    /* Le rouge s'en va, l'orange vient : en attente de validation. Le
       commentaire d'ODC — motif du rejet ou du signalement — reste en place,
       lisible jusqu'à la décision suivante. */
    await pool.query(
      `UPDATE activities
          SET reliability_status = 'a_verifier',
              reliability_manual_override = FALSE,
              validation_origine = 'corrigee',
              corrigee_le = NOW(),
              needs_attention = FALSE
        WHERE id = $1`,
      [id]
    );
    await consigner(req, {
      activityId: id,
      type: "correction",
      commentaire: quoi.resume || null,
      details: quoi.details || {},
      statutAvant: activite.needs_attention ? "signalee" : "rejetee",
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

/**
 * Signaler : le repère rouge « à corriger », avec le commentaire d'ODC.
 * Réservé aux administrateurs — le partenaire ne le pose ni ne l'enlève :
 * c'est sa correction qui le lève.
 */
async function signaler(req, activityId, commentaire) {
  await journalPret();
  const id = Number(activityId);
  const { rows: [a] } = await pool.query(
    "SELECT id, title, reliability_status, needs_attention FROM activities WHERE id = $1",
    [id]
  );
  if (!a) return null;
  const { rows: [apres] } = await pool.query(
    `UPDATE activities
        SET needs_attention = TRUE, attention_comment = $2, attention_le = NOW(), corrigee_le = NULL
      WHERE id = $1
      RETURNING needs_attention, attention_comment, attention_le`,
    [id, commentaire]
  );
  await consigner(req, {
    activityId: id,
    type: "signalement",
    commentaire,
    statutAvant: a.needs_attention ? "signalee" : a.reliability_status,
    statutApres: "signalee",
  });
  return { ...a, ...apres };
}

/* Retirer le signalement : décision d'ODC, notée au journal. */
async function retirerSignalement(req, activityId) {
  await journalPret();
  const id = Number(activityId);
  const { rows: [a] } = await pool.query(
    `UPDATE activities
        SET needs_attention = FALSE, attention_comment = NULL, attention_le = NULL
      WHERE id = $1
      RETURNING id, title, reliability_status, needs_attention, attention_comment`,
    [id]
  );
  if (!a) return null;
  await consigner(req, {
    activityId: id,
    type: "annulation",
    commentaire: "Signalement retiré par ODC.",
    statutAvant: "signalee",
    statutApres: a.reliability_status,
  });
  return a;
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

module.exports = { consigner, apresModification, lireJournal, signaler, retirerSignalement, nomAuteur };
