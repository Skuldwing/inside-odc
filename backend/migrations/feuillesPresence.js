const pool = require("../db");

/**
 * Les feuilles de présence signées, sur papier, jointes à leur activité.
 *
 * La liste importée dit qui était là ; la feuille signée le prouve. Les
 * partenaires la gardent, la scannent ou la photographient : elle se dépose
 * sur la fiche de l'activité, en PDF ou en image, à côté des photos — mais à
 * part, parce qu'une photo d'atelier et une preuve de présence ne servent pas
 * à la même chose, et que le nombre de photos entre dans les contrôles.
 *
 * Le fichier est dans la base, comme les photos et le rapport : le disque des
 * serveurs ne survit pas aux redéploiements.
 */
async function ensureFeuillesPresence() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS activite_feuilles_presence (
      id              SERIAL PRIMARY KEY,
      activity_id     INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
      nom_fichier     TEXT NOT NULL,
      mime_type       TEXT NOT NULL,
      taille          INTEGER NOT NULL,
      data            BYTEA NOT NULL,
      depose_par      INTEGER,
      depose_par_nom  TEXT,
      depose_le       TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await pool.query(
    "CREATE INDEX IF NOT EXISTS activite_feuilles_presence_activite_idx ON activite_feuilles_presence (activity_id)"
  );
}

let pret = null;
function feuillesPretes() {
  if (!pret) {
    pret = ensureFeuillesPresence().catch((e) => {
      pret = null;
      throw e;
    });
  }
  return pret;
}

module.exports = { ensureFeuillesPresence, feuillesPretes };
