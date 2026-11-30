const pool = require("../db");
const { validationPrete } = require("./validationActivites");
const { ensureActivityAttentionSchema } = require("./activityAttention");

/**
 * Le journal d'une activité : ce qu'ODC en a dit, et ce qui y a changé.
 *
 * Un administrateur rejette ou signale une activité avec un commentaire. Le
 * partenaire la corrige, elle repasse en attente, l'administrateur la revoit.
 * Rien de cela ne laissait de trace : le commentaire disparaissait de l'écran
 * du partenaire dès qu'il renvoyait l'activité — sans même l'avoir corrigée —,
 * et l'administrateur qui la revoyait ne savait pas ce qui avait changé.
 *
 * Trois colonnes sur l'activité :
 *   validation_type  « rejet » : la nature de la dernière décision négative ;
 *   attention_le     quand ODC a signalé l'activité (repère rouge « à
 *                    corriger », needs_attention + attention_comment) ;
 *   corrigee_le      quand le partenaire a corrigé l'activité depuis cette
 *                    remarque — c'est ce qui la fait passer du rouge à
 *                    l'orange, en attente de validation.
 *
 * Et une table, « activite_journal » : une ligne par décision d'ODC et par
 * modification, avec son auteur, son commentaire, et pour une modification
 * ce qu'il y avait avant et ce qu'il y a après. On n'y supprime rien : c'est
 * l'historique que l'administrateur lit sur la fiche.
 */
async function ensureJournalActivite() {
  await validationPrete();
  /* Le signalement est le repère « à corriger » (needs_attention,
     attention_comment) : on lui ajoute sa date. */
  await ensureActivityAttentionSchema();
  await pool.query(`
    ALTER TABLE activities
      ADD COLUMN IF NOT EXISTS validation_type TEXT,
      ADD COLUMN IF NOT EXISTS corrigee_le TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS attention_le TIMESTAMPTZ
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS activite_journal (
      id           SERIAL PRIMARY KEY,
      activity_id  INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
      type         TEXT NOT NULL,
      auteur_id    INTEGER,
      auteur_nom   TEXT,
      auteur_role  TEXT,
      commentaire  TEXT,
      details      JSONB NOT NULL DEFAULT '{}'::jsonb,
      statut_avant TEXT,
      statut_apres TEXT,
      cree_le      TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await pool.query(
    "CREATE INDEX IF NOT EXISTS activite_journal_activite_idx ON activite_journal (activity_id, cree_le)"
  );
  /* Les rejets d'avant ce journal : leur type est connu, c'en sont. */
  await pool.query(`
    UPDATE activities SET validation_type = 'rejet'
     WHERE reliability_status = 'rejetee' AND validation_type IS NULL
  `);
}

let pret = null;
function journalPret() {
  if (!pret) {
    pret = ensureJournalActivite().catch((e) => {
      pret = null;
      throw e;
    });
  }
  return pret;
}

module.exports = { ensureJournalActivite, journalPret };
