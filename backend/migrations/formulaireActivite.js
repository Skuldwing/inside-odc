const pool = require("../db");

/**
 * Un formulaire mis en activité.
 *
 * Un formulaire peut servir d'inscription ou d'émargement à une activité :
 * on le rattache à l'activité, et ses réponses deviennent la matière de sa
 * liste de présences. Mais pas directement. Une réponse de formulaire n'est
 * pas une ligne de liste : les questions ne portent pas les mêmes noms, une
 * personne peut répondre deux fois, un champ libre peut contenir n'importe
 * quoi. Les chiffres du centre ne comptent que des listes vérifiées.
 *
 * Les réponses restent donc dans le formulaire, « à traiter », tant qu'un
 * administrateur ne les a pas mises au format des listes de la plateforme et
 * importées dans l'activité — par le même chemin que n'importe quelle liste
 * (vérification avant import, revue des doublons). Une réponse traitée est
 * datée, et rattachée à l'activité où elle est entrée : elle ne sera pas
 * importée une seconde fois.
 *
 *   forms.activity_id                 l'activité du formulaire (ou aucune)
 *   forms.correspondance              quelle question remplit quelle colonne
 *                                     de la liste — retenue d'un traitement
 *                                     à l'autre
 *   form_submissions.traitee_le       quand la réponse est entrée dans une
 *                                     liste (NULL : à traiter)
 *   form_submissions.traitee_par_nom  qui l'a traitée
 *   form_submissions.traitee_activity_id  dans quelle activité
 */
async function ensureFormulaireActivite() {
  await pool.query("ALTER TABLE forms ADD COLUMN IF NOT EXISTS activity_id INTEGER REFERENCES activities(id) ON DELETE SET NULL");
  await pool.query("ALTER TABLE forms ADD COLUMN IF NOT EXISTS correspondance JSONB");
  await pool.query("ALTER TABLE form_submissions ADD COLUMN IF NOT EXISTS traitee_le TIMESTAMPTZ");
  await pool.query("ALTER TABLE form_submissions ADD COLUMN IF NOT EXISTS traitee_par_nom TEXT");
  await pool.query("ALTER TABLE form_submissions ADD COLUMN IF NOT EXISTS traitee_activity_id INTEGER REFERENCES activities(id) ON DELETE SET NULL");
  await pool.query("CREATE INDEX IF NOT EXISTS forms_activity_idx ON forms (activity_id)");
  await pool.query(
    "CREATE INDEX IF NOT EXISTS form_submissions_a_traiter_idx ON form_submissions (form_id, id) WHERE traitee_le IS NULL"
  );
}

let pret = null;
function formulaireActivitePret() {
  if (!pret) {
    pret = ensureFormulaireActivite().catch((e) => {
      pret = null;
      throw e;
    });
  }
  return pret;
}

module.exports = { ensureFormulaireActivite, formulaireActivitePret };
