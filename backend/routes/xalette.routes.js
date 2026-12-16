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
      await pool.query(`CREATE TABLE IF NOT EXISTS xalette_archive_folders (
        id SERIAL PRIMARY KEY, name TEXT NOT NULL, emoji TEXT NOT NULL DEFAULT '📁',
        color TEXT NOT NULL DEFAULT 'pink', event_date DATE,
        uploaded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`);
      await pool.query(`CREATE TABLE IF NOT EXISTS xalette_archive_items (
        id SERIAL PRIMARY KEY, folder_id INTEGER NOT NULL REFERENCES xalette_archive_folders(id) ON DELETE CASCADE,
        kind TEXT NOT NULL CHECK (kind IN ('file','text')), title TEXT NOT NULL,
        body TEXT, filename TEXT, mime_type TEXT, file_size BIGINT, file_data BYTEA,
        uploaded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`);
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

router.get('/archive/folders', async (_req, res) => {
  try {
    const result = await pool.query(`SELECT f.*, COUNT(i.id)::int AS item_count FROM xalette_archive_folders f LEFT JOIN xalette_archive_items i ON i.folder_id=f.id GROUP BY f.id ORDER BY f.event_date DESC NULLS LAST, f.created_at DESC`);
    res.json(result.rows);
  } catch (error) { console.error('[XALLETTE ARCHIVE FOLDERS]', error); res.status(500).json({ error: "Impossible de charger les dossiers." }); }
});
router.post('/archive/folders', async (req, res) => {
  const name = String(req.body.name || '').trim().slice(0, 180);
  if (!name) return res.status(400).json({ error: 'Donne un nom au dossier.' });
  try {
    const result = await pool.query(`INSERT INTO xalette_archive_folders (name,emoji,color,event_date,uploaded_by) VALUES ($1,$2,$3,$4,$5) RETURNING *, 0::int AS item_count`, [name, String(req.body.emoji || '📁').slice(0,8), String(req.body.color || 'pink').slice(0,20), req.body.event_date || null, req.user.id]);
    res.status(201).json(result.rows[0]);
  } catch (error) { console.error('[XALLETTE ARCHIVE CREATE]', error); res.status(500).json({ error: "Impossible de créer le dossier." }); }
});
router.patch('/archive/folders/:id', async (req, res) => {
  const name = String(req.body.name || '').trim().slice(0,180);
  if (!name) return res.status(400).json({ error: 'Le nom du dossier est obligatoire.' });
  try {
    const result = await pool.query(`UPDATE xalette_archive_folders SET name=$1, emoji=$2, color=$3, event_date=$4, updated_at=NOW() WHERE id=$5 RETURNING *`, [name, String(req.body.emoji || '📁').slice(0,8), String(req.body.color || 'pink').slice(0,20), req.body.event_date || null, req.params.id]);
    if (!result.rowCount) return res.status(404).json({ error: 'Dossier introuvable.' });
    res.json(result.rows[0]);
  } catch (error) { console.error('[XALLETTE ARCHIVE UPDATE]', error); res.status(500).json({ error: "Impossible de modifier le dossier." }); }
});
router.delete('/archive/folders/:id', async (req, res) => {
  try { const result = await pool.query('DELETE FROM xalette_archive_folders WHERE id=$1', [req.params.id]); if (!result.rowCount) return res.status(404).json({ error: 'Dossier introuvable.' }); res.status(204).end(); }
  catch (error) { console.error('[XALLETTE ARCHIVE DELETE]', error); res.status(500).json({ error: "Impossible de supprimer le dossier." }); }
});
router.get('/archive/folders/:id/items', async (req, res) => {
  try { const result = await pool.query(`SELECT id,folder_id,kind,title,body,filename,mime_type,file_size,created_at,updated_at FROM xalette_archive_items WHERE folder_id=$1 ORDER BY created_at DESC,id DESC`, [req.params.id]); res.json(result.rows); }
  catch (error) { console.error('[XALLETTE ARCHIVE ITEMS]', error); res.status(500).json({ error: "Impossible de charger les éléments." }); }
});
const MAX_ARCHIVE_FILES = 5;
const archiveUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_CONTENT_SIZE, files: MAX_ARCHIVE_FILES }, fileFilter: (_req,file,cb) => {
  const ok = /^(image\/|video\/|application\/(pdf|msword|vnd\.ms-powerpoint|vnd\.openxmlformats-officedocument\.(wordprocessingml\.document|presentationml\.presentation))$)/i.test(file.mimetype || '');
  cb(ok ? null : Object.assign(new Error('Formats acceptés : images, vidéos, PDF, Word ou PowerPoint.'), { status: 400 }), ok);
} });
function receiveArchiveFiles(req,res,next) { archiveUpload.array('files', MAX_ARCHIVE_FILES)(req,res,(error) => { if (!error) return next(); const message = error.code === 'LIMIT_FILE_SIZE' ? 'Un fichier dépasse 25 Mo.' : error.code === 'LIMIT_FILE_COUNT' ? `Choisis ${MAX_ARCHIVE_FILES} fichiers maximum par envoi.` : error.message || 'Fichier invalide.'; return res.status(400).json({ error: message }); }); }
router.post('/archive/folders/:id/items/files', receiveArchiveFiles, async (req,res) => {
  if (!req.files?.length) return res.status(400).json({ error: 'Choisis au moins un fichier.' });
  let client;
  try {
    client = await pool.connect();
    await client.query('BEGIN');
    const folder = await client.query('SELECT id FROM xalette_archive_folders WHERE id=$1', [req.params.id]);
    if (!folder.rowCount) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Dossier introuvable.' }); }
    const saved = [];
    for (const file of req.files) {
      const filename = path.basename(file.originalname || 'fichier');
      const title = path.basename(filename, path.extname(filename)).slice(0, 180) || 'Fichier';
      const result = await client.query(
        `INSERT INTO xalette_archive_items (folder_id,kind,title,filename,mime_type,file_size,file_data,uploaded_by)
         VALUES ($1,'file',$2,$3,$4,$5,$6,$7)
         RETURNING id,folder_id,kind,title,filename,mime_type,file_size,created_at,updated_at`,
        [req.params.id,title,filename,file.mimetype,file.size,file.buffer,req.user.id],
      );
      saved.push(result.rows[0]);
    }
    await client.query('COMMIT');
    res.status(201).json(saved);
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    console.error('[XALLETTE ARCHIVE FILES]',error);
    res.status(500).json({ error: "Impossible d'enregistrer les fichiers." });
  } finally { client?.release(); }
});
router.post('/archive/folders/:id/items/text', async (req,res) => {
  const title=String(req.body.title||'').trim().slice(0,180), body=String(req.body.body||'').trim().slice(0,50000);
  if(!title||!body) return res.status(400).json({error:'Ajoute un titre et un texte.'});
  try { const result=await pool.query(`INSERT INTO xalette_archive_items(folder_id,kind,title,body,uploaded_by) SELECT $1,'text',$2,$3,$4 WHERE EXISTS(SELECT 1 FROM xalette_archive_folders WHERE id=$1) RETURNING id,folder_id,kind,title,body,created_at,updated_at`,[req.params.id,title,body,req.user.id]); if(!result.rowCount) return res.status(404).json({error:'Dossier introuvable.'}); res.status(201).json(result.rows[0]); }
  catch(error){console.error('[XALLETTE ARCHIVE TEXT]',error);res.status(500).json({error:"Impossible d'enregistrer le texte."});}
});
router.patch('/archive/items/:id', async (req,res) => {
  const title=String(req.body.title||'').trim().slice(0,180), body=String(req.body.body||'').slice(0,50000);
  if(!title) return res.status(400).json({error:'Le titre est obligatoire.'});
  try { const result=await pool.query(`UPDATE xalette_archive_items SET title=$1, body=CASE WHEN kind='text' THEN $2 ELSE body END, updated_at=NOW() WHERE id=$3 RETURNING id,folder_id,kind,title,body,filename,mime_type,file_size,created_at,updated_at`,[title,body,req.params.id]); if(!result.rowCount) return res.status(404).json({error:'Élément introuvable.'}); res.json(result.rows[0]); }
  catch(error){console.error('[XALLETTE ARCHIVE ITEM UPDATE]',error);res.status(500).json({error:"Impossible de modifier l'élément."});}
});
router.delete('/archive/items/:id', async (req,res) => {
  try { const result=await pool.query('DELETE FROM xalette_archive_items WHERE id=$1',[req.params.id]); if(!result.rowCount)return res.status(404).json({error:'Élément introuvable.'});res.status(204).end(); }
  catch(error){console.error('[XALLETTE ARCHIVE ITEM DELETE]',error);res.status(500).json({error:"Impossible de supprimer l'élément."});}
});
router.get('/archive/items/:id/download', async (req,res) => {
  try { const result=await pool.query("SELECT filename,mime_type,file_data FROM xalette_archive_items WHERE id=$1 AND kind='file'",[req.params.id]); if(!result.rowCount)return res.status(404).json({error:'Fichier introuvable.'}); const file=result.rows[0];res.setHeader('Content-Type',file.mime_type||'application/octet-stream');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Cache-Control','private, no-store');res.attachment(file.filename);res.send(file.file_data); }
  catch(error){console.error('[XALLETTE ARCHIVE DOWNLOAD]',error);res.status(500).json({error:'Téléchargement impossible.'});}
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
