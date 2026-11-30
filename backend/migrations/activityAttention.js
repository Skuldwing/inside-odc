const pool = require("../db");

let schemaReady;

async function ensureActivityAttentionSchema() {
  if (!schemaReady) {
    schemaReady = pool.query(`
      ALTER TABLE activities
      ADD COLUMN IF NOT EXISTS needs_attention BOOLEAN NOT NULL DEFAULT FALSE
    `).catch((error) => {
      schemaReady = null;
      throw error;
    });
  }
  await schemaReady;
}

module.exports = { ensureActivityAttentionSchema };
