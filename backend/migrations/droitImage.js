const pool = require("../db");

/**
 * Les autorisations de droit à l'image, signées en ligne.
 *
 * Une ligne par signature : qui, pour quel événement, ce qui est autorisé
 * (photo, vidéo, voix), la signature tracée à l'écran, et le PDF produit au
 * moment de la signature. Le PDF est gardé tel quel : c'est la pièce, et il
 * ne doit pas changer si le texte de l'autorisation évolue plus tard — d'où
 * aussi la version du texte, rangée à côté.
 *
 * Fichiers dans la base, comme les feuilles de présence : le disque des
 * serveurs ne survit pas aux redéploiements.
 *
 * Un retrait (la personne revient sur son accord) ne supprime rien : il est
 * daté et motivé, et la liste le montre. Les utilisations antérieures restent
 * couvertes ; les suivantes non.
 */
async function ensureDroitImage() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS droits_image (
      id                      SERIAL PRIMARY KEY,
      reference               TEXT NOT NULL UNIQUE,
      jeton                   TEXT NOT NULL,
      activity_id             INTEGER REFERENCES activities(id) ON DELETE SET NULL,
      evenement               TEXT NOT NULL,
      evenement_date          DATE,
      majeur                  BOOLEAN NOT NULL DEFAULT TRUE,
      nom                     TEXT NOT NULL,
      prenom                  TEXT NOT NULL,
      telephone               TEXT,
      email                   TEXT,
      adresse                 TEXT,
      representant_nom        TEXT,
      representant_prenom     TEXT,
      representant_lien       TEXT,
      autorise_photo          BOOLEAN NOT NULL DEFAULT FALSE,
      autorise_video          BOOLEAN NOT NULL DEFAULT FALSE,
      autorise_voix           BOOLEAN NOT NULL DEFAULT FALSE,
      fait_a                  TEXT NOT NULL,
      signature_png           BYTEA NOT NULL,
      texte_version           TEXT NOT NULL,
      pdf                     BYTEA NOT NULL,
      ip                      TEXT,
      user_agent              TEXT,
      copie_envoyee           BOOLEAN NOT NULL DEFAULT FALSE,
      signe_le                TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      retire_le               TIMESTAMPTZ,
      retire_par_nom          TEXT,
      retire_motif            TEXT
    )
  `);
  /* Une autorisation générique couvre les activités et événements de l'ODC
     en général, sans en nommer un. */
  await pool.query("ALTER TABLE droits_image ADD COLUMN IF NOT EXISTS generique BOOLEAN NOT NULL DEFAULT FALSE");
  await pool.query("CREATE INDEX IF NOT EXISTS droits_image_signe_idx ON droits_image (signe_le DESC)");
  await pool.query("CREATE INDEX IF NOT EXISTS droits_image_activite_idx ON droits_image (activity_id)");
}

let pret = null;
function droitImagePret() {
  if (!pret) {
    pret = ensureDroitImage().catch((e) => {
      pret = null;
      throw e;
    });
  }
  return pret;
}

module.exports = { ensureDroitImage, droitImagePret };
