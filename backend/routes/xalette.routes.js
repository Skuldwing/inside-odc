const express = require("express");
const multer = require("multer");
const path = require("node:path");
const pool = require("../db");
const authMiddleware = require("../middleware/auth.middleware");
const requireTeamOdc = require("../middleware/teamOdc.middleware");
const { logAudit } = require("../services/audit");

const router = express.Router();
const MAX_PRESENTATION_SIZE = 25 * 1024 * 1024;
const MAX_CONTENT_SIZE = 25 * 1024 * 1024;
const MIME_BY_EXTENSION = {
  ppt: ["application/vnd.ms-powerpoint", "application/octet-stream"],
  pptx: ["application/vnd.openxmlformats-officedocument.presentationml.presentation", "application/octet-stream"],
};

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_PRESENTATION_SIZE },
  fileFilter: (_req, file, callback) => {
    const extension = path.extname(file.originalname || "").slice(1).toLowerCase();
    if (!MIME_BY_EXTENSION[extension]?.includes(file.mimetype)) {
      return callback(Object.assign(new Error("Choisis un fichier PowerPoint .ppt ou .pptx."), { status: 400 }));
    }
    callback(null, true);
  },
});
const contentUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_CONTENT_SIZE },
  fileFilter: (_req, file, callback) => {
    const allowed = /^(image\/|video\/|application\/pdf$|application\/vnd\.openxmlformats-officedocument\.(wordprocessingml\.document|presentationml\.presentation)$|application\/msword$|application\/vnd\.ms-powerpoint$)/i;
    if (!allowed.test(file.mimetype || "")) {
      return callback(Object.assign(new Error("Formats acceptés : image, vidéo, PDF, Word ou PowerPoint."), { status: 400 }));
    }
    callback(null, true);
  },
});

let schemaPromise;
async function ensureSchema() {
  if (!schemaPromise) {
    schemaPromise = (async () => {
      await pool.query("CREATE SEQUENCE IF NOT EXISTS xalette_presentation_reference_seq");
      await pool.query("CREATE SEQUENCE IF NOT EXISTS xalette_content_reference_seq");
      await pool.query(`
        CREATE TABLE IF NOT EXISTS xalette_presentations (
          id SERIAL PRIMARY KEY,
          reference TEXT NOT NULL UNIQUE,
          title TEXT NOT NULL,
          filename TEXT NOT NULL,
          mime_type TEXT NOT NULL,
          file_size BIGINT NOT NULL,
          file_data BYTEA NOT NULL,
          uploaded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `);
      await pool.query(`
        CREATE TABLE IF NOT EXISTS xalette_content_assets (
          id SERIAL PRIMARY KEY,
          reference TEXT NOT NULL UNIQUE,
          title TEXT NOT NULL,
          filename TEXT NOT NULL,
          mime_type TEXT NOT NULL,
          file_size BIGINT NOT NULL,
          file_data BYTEA NOT NULL,
          uploaded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `);
    })().catch((error) => {
      schemaPromise = null;
      throw error;
    });
  }
  await schemaPromise;
}

router.use(authMiddleware, requireTeamOdc);
router.use((req, res, next) => {
  ensureSchema().then(() => next()).catch((error) => {
    console.error("[XALLETTE PRESENTATIONS SCHEMA]", error);
    res.status(500).json({ error: "La bibliothèque PowerPoint est indisponible." });
  });
});

function receivePowerPoint(req, res, next) {
  upload.single("file")(req, res, (error) => {
    if (!error) return next();
    if (error.code === "LIMIT_FILE_SIZE") {
      return res.status(400).json({ error: "Le PowerPoint dépasse la limite de 25 Mo." });
    }
    return res.status(400).json({ error: error.message || "Le fichier n'a pas pu être lu." });
  });
}

function receiveContent(req, res, next) {
  contentUpload.single("file")(req, res, (error) => {
    if (!error) return next();
    if (error.code === "LIMIT_FILE_SIZE") {
      return res.status(400).json({ error: "Le fichier dépasse la limite de 25 Mo." });
    }
    return res.status(400).json({ error: error.message || "Le fichier n'a pas pu être lu." });
  });
}

router.get("/contents", async (_req, res) => {
  try {
    const result = await pool.query(`
      SELECT d.id, d.reference, d.title, d.filename, d.mime_type, d.file_size,
             d.uploaded_by, COALESCE(u.full_name, u.email, 'Compte supprimé') AS uploader_name,
             d.created_at
      FROM xalette_content_assets d
      LEFT JOIN users u ON u.id = d.uploaded_by
      ORDER BY d.created_at DESC, d.id DESC
    `);
    res.json(result.rows);
  } catch (error) {
    console.error("[XALLETTE CONTENT LIST]", error);
    res.status(500).json({ error: "Impossible de charger les contenus." });
  }
});

router.post("/contents", receiveContent, async (req, res) => {
  if (!req.file) return res.status(400).json({ error: "Sélectionne un fichier à déposer." });
  const title = String(req.body.title || req.file.originalname || "").trim().slice(0, 180);
  if (!title) return res.status(400).json({ error: "Donne un titre à ce contenu." });
  try {
    const sequence = await pool.query("SELECT nextval('xalette_content_reference_seq') AS value");
    const reference = `XAL-CONT-${new Date().getFullYear()}-${String(sequence.rows[0].value).padStart(5, "0")}`;
    const filename = path.basename(req.file.originalname || "contenu");
    const result = await pool.query(
      `INSERT INTO xalette_content_assets (reference, title, filename, mime_type, file_size, file_data, uploaded_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id, reference, title, filename, mime_type, file_size, uploaded_by, created_at`,
      [reference, title, filename, req.file.mimetype, req.file.size, req.file.buffer, req.user.id],
    );
    const asset = result.rows[0];
    logAudit(req, "CREATE", "xalette_content_assets", asset.id, asset.title, { reference, filename });
    res.status(201).json({ ...asset, uploader_name: req.user.full_name || req.user.email || "Équipe ODC" });
  } catch (error) {
    console.error("[XALLETTE CONTENT UPLOAD]", error);
    res.status(500).json({ error: "Impossible d'enregistrer ce contenu." });
  }
});

router.get("/contents/:id/download", async (req, res) => {
  try {
    const result = await pool.query(
      "SELECT reference, filename, mime_type, file_data FROM xalette_content_assets WHERE id = $1",
      [req.params.id],
    );
    if (!result.rowCount) return res.status(404).json({ error: "Contenu introuvable." });
    const file = result.rows[0];
    res.setHeader("Content-Type", file.mime_type || "application/octet-stream");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "private, no-store");
    res.attachment(file.filename);
    res.setHeader("X-Xalette-Reference", file.reference);
    res.send(file.file_data);
  } catch (error) {
    console.error("[XALLETTE CONTENT DOWNLOAD]", error);
    res.status(500).json({ error: "Impossible de télécharger ce contenu." });
  }
});

router.get("/presentations", async (_req, res) => {
  try {
    const result = await pool.query(`
      SELECT d.id, d.reference, d.title, d.filename, d.mime_type, d.file_size,
             d.uploaded_by, COALESCE(u.full_name, u.email, 'Compte supprimé') AS uploader_name,
             d.created_at
      FROM xalette_presentations d
      LEFT JOIN users u ON u.id = d.uploaded_by
      ORDER BY d.created_at DESC, d.id DESC
    `);
    res.json(result.rows);
  } catch (error) {
    console.error("[XALLETTE PRESENTATIONS LIST]", error);
    res.status(500).json({ error: "Impossible de charger les PowerPoints." });
  }
});

router.post("/presentations", receivePowerPoint, async (req, res) => {
  if (!req.file) return res.status(400).json({ error: "Sélectionne un fichier PowerPoint à déposer." });
  const title = String(req.body.title || "").trim().slice(0, 180);
  if (!title) return res.status(400).json({ error: "Donne un titre à ce PowerPoint." });

  let client;
  try {
    client = await pool.connect();
    await client.query("BEGIN");
    const sequence = await client.query("SELECT nextval('xalette_presentation_reference_seq') AS value");
    const reference = `XAL-${new Date().getFullYear()}-${String(sequence.rows[0].value).padStart(5, "0")}`;
    const filename = path.basename(req.file.originalname || "presentation.pptx");
    const result = await client.query(
      `INSERT INTO xalette_presentations
       (reference, title, filename, mime_type, file_size, file_data, uploaded_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id, reference, title, filename, mime_type, file_size, uploaded_by, created_at`,
      [reference, title, filename, req.file.mimetype, req.file.size, req.file.buffer, req.user.id],
    );
    await client.query("COMMIT");
    const presentation = result.rows[0];
    logAudit(req, "CREATE", "xalette_presentations", presentation.id, presentation.title, {
      reference: presentation.reference,
      filename: presentation.filename,
    });
    res.status(201).json(presentation);
  } catch (error) {
    if (client) await client.query("ROLLBACK").catch(() => {});
    console.error("[XALLETTE PRESENTATION UPLOAD]", error);
    res.status(500).json({ error: "Impossible d'enregistrer ce PowerPoint." });
  } finally {
    client?.release();
  }
});

router.get("/presentations/:id/download", async (req, res) => {
  try {
    const result = await pool.query(
      "SELECT reference, filename, mime_type, file_data FROM xalette_presentations WHERE id = $1",
      [req.params.id],
    );
    if (!result.rowCount) return res.status(404).json({ error: "PowerPoint introuvable." });
    const file = result.rows[0];
    res.setHeader("Content-Type", file.mime_type || "application/octet-stream");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "private, no-store");
    res.attachment(file.filename);
    res.setHeader("X-Xalette-Reference", file.reference);
    res.send(file.file_data);
  } catch (error) {
    console.error("[XALLETTE PRESENTATION DOWNLOAD]", error);
    res.status(500).json({ error: "Impossible de télécharger ce PowerPoint." });
  }
});

module.exports = router;
