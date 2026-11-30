const pool = require("../db");

let schemaReady;

async function ensureActivityScheduleSchema() {
  if (!schemaReady) {
    schemaReady = pool.query(`
      ALTER TABLE activities
      ADD COLUMN IF NOT EXISTS start_time TIME,
      ADD COLUMN IF NOT EXISTS end_time TIME
    `).catch((error) => {
      schemaReady = null;
      throw error;
    });
  }
  await schemaReady;
}

module.exports = { ensureActivityScheduleSchema };
