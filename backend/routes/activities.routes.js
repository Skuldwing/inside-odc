const express = require("express");
const multer = require("multer");
const pool = require("../db");
const authMiddleware = require("../middleware/auth.middleware");
const requireAdmin = require("../middleware/role.middleware");
const { sendEmail } = require("../services/mail");
const { trierAdresses } = require("../services/adressesValides");
const { attestationPourActivite, moduleRetenu } = require("../services/attestationActivite");

const { getTemplate, renderTemplate, phraseOrganisateur, blocDetails, lienSignalement, composerEmail } = require("./emailTemplates.routes");
const { logAudit } = require("../services/audit");
const { computeAndStoreReliability, masquerControles } = require("../services/reliability");
const { validationPrete } = require("../migrations/validationActivites");
const { journalPret } = require("../migrations/journalActivite");
const { apresModification, lireJournal, signaler, retirerSignalement } = require("../services/journalActivite");
const { ensureCoachDevicesSchema, tableAbsente } = require("../migrations/coachDevices");
const { ensureActivityTasksSchema } = require("../migrations/activityTasks");
const { ensureActivityAttentionSchema } = require("../migrations/activityAttention");
const { ensureActivityScheduleSchema } = require("../migrations/activitySchedule");
const { ensureAttestationsEnvoyees } = require("../migrations/attestationsEnvoyees");
const { ensureEmargementPartenaire, emargementPret } = require("../migrations/emargementPartenaire");
const { EMARGEMENT_ACTIF_SQL, EMARGEMENT_MOTIF_SQL, ouvertALaDate } = require("../services/emargement");
const { ensureListeTelleQuelle } = require("../migrations/listeTelleQuelle");
const { feuillesPretes } = require("../migrations/feuillesPresence");
/* Reunir deux fiches sans rien supprimer : c'est la meme mecanique que la
   revue des doublons, et elle doit le rester. */
const { reunir } = require("../services/identite");
const { analyserDoublons } = require("../services/doublonsListe");
const { cacheeAuPartenaire, sansActivitesDeCoach } = require("../services/activitesDeCoach");
const { cloisonner } = require("../services/cloisonnementCoachs");
const { generateActivityReport, REPORT_TYPES } = require("../services/activityReport");

const router = express.Router();
/* Toute modification d'une activité est notée à son journal ; sur une
   activité rejetée ou signalée, celle du partenaire la remet en attente. */
router.use("/:id", suivreModifications);

/* Le schéma doit être prêt avant les lectures de liste et de fiche, même si
   un premier appel arrive pendant le démarrage du serveur. */
router.use((req, res, next) => {
  Promise.all([ensureActivityAttentionSchema(), ensureActivityScheduleSchema()])
    .then(() => next())
    .catch((err) => {
      console.error("[ACTIVITY ATTENTION SCHEMA]", err);
      res.status(500).json({ error: "Le suivi des activités est indisponible." });
    });
});

const reportUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

const PHOTO_MAX_PER_ACTIVITY = 8;

const photoUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 3 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (file.mimetype.startsWith("image/")) cb(null, true);
    else cb(new Error("Seules les images sont acceptées"));
  },
});

/* Colonnes d'activites renvoyees par l'API — report_data en est volontairement
   absente. C'est le PDF du rapport, jusqu'a 10 Mo, stocke dans la table : un
   « SELECT a.* » l'embarquait dans chaque reponse. Node serialise un Buffer en
   { "type": "Buffer", "data": [171, 205, ...] }, soit environ quatre octets de
   JSON par octet de PDF — la liste des activites pesait des dizaines de Mo.
   Le fichier se telecharge par /activities/:id/report, et report_filename
   suffit a savoir qu'il existe. */
/* Les memes colonnes, sans prefixe de table : pour les clauses RETURNING, qui
   renvoyaient « * » — donc le PDF du rapport a chaque enregistrement. */
const ACTIVITY_RETURNING = `
  id, title, description, activity_date, duration_hours, location,
  device_id, partner_id, created_by, created_at, participants_manual,
  date_fin, start_time, end_time, coach_id, report_filename, mode, reliability_score,
  reliability_status, reliability_details, reliability_manual_override,
  duplicate_of, form_id, emargement_ferme_manuellement, list_export_name,
  needs_attention, attention_comment
`;

const ACTIVITY_COLUMNS = `
  a.id, a.title, a.description, a.activity_date, a.duration_hours, a.location,
  a.device_id, a.partner_id, a.created_by, a.created_at, a.participants_manual,
  a.date_fin, a.start_time, a.end_time, a.coach_id, a.report_filename, a.mode, a.reliability_score,
  a.reliability_status, a.reliability_details, a.reliability_manual_override,
  a.duplicate_of, a.form_id, a.emargement_ferme_manuellement, a.list_export_name,
  a.needs_attention, a.attention_comment,
  /* La liste est-elle entree telle qu'elle a ete ecrite, et quelqu'un
     l'a-t-il regardee depuis ? Un effectif sous reserve doit se voir des la
     liste des activites : sinon il finit dans un rapport comme s'il etait
     sur. */
  a.liste_telle_quelle, a.liste_validee_le, a.liste_validee_par_nom
`;

/* Un administrateur peut confier une activite a un coach. On verifie que
   l'identifiant recu designe bien un compte de ce role : sans ce controle, on
   pourrait rattacher une activite a un partenaire ou a un lecteur, qui la
   verrait apparaitre sans rien y comprendre. */
async function coachValide(coachId) {
  if (!coachId) return null;
  const res = await pool.query(
    "SELECT id FROM users WHERE id = $1 AND role = 'coach'",
    [coachId]
  );
  return res.rows[0]?.id ?? null;
}

/* Dispositifs confies au coach. Ses activites recevaient device_id = NULL
   d'office : elles n'apparaissaient donc dans aucune repartition par
   dispositif, alors que ce sont elles qui les remplissent. */
async function dispositifsDuCoach(userId) {
  try {
    const res = await pool.query(
      "SELECT device_id FROM user_devices WHERE user_id = $1",
      [userId]
    );
    return res.rows.map((r) => r.device_id);
  } catch (err) {
    if (!tableAbsente(err)) throw err;
    await ensureCoachDevicesSchema();
    return [];
  }
}

/* Le dispositif retenu pour un coach : celui demande s'il lui est confie,
   rien sinon. Un coach ne choisit pas dans le catalogue entier. */
async function dispositifAutorisePourCoach(userId, deviceId) {
  const demande = Number(deviceId) || null;
  if (!demande) return null;
  const autorises = await dispositifsDuCoach(userId);
  return autorises.includes(demande) ? demande : null;
}

function requireWriteAccess(req, res, next) {
  if (req.user.role === "viewer") {
    return res.status(403).json({ error: "Accès refusé" });
  }
  next();
}

/* Ce qui, sur une activité, compte comme une modification — et donc, sur une
   activité rejetée ou signalée par ODC, comme une correction. Les tâches de
   la checklist, l'envoi des attestations ou l'émargement n'en sont pas : ils
   ne changent rien à ce qui est déclaré. */
function modificationDe(req, cheminRelatif) {
  const chemin = String(cheminRelatif || "").replace(/\/+$/, "");
  const m = req.method;
  if (m === "POST" && chemin === "/participants") {
    const b = req.body || {};
    const nom = [b.prenom, b.nom].filter(Boolean).join(" ");
    return { resume: "participant ajouté à la liste", details: nom ? { participant: nom } : { participant_id: b.participant_id ?? null } };
  }
  if (m === "DELETE" && /^\/participants\/\d+$/.test(chemin)) {
    return { resume: "participant retiré de la liste", details: { participant_id: Number(chemin.split("/").pop()) } };
  }
  if (m === "DELETE" && chemin === "/participants") return { resume: "liste de présences vidée", details: {} };
  if (m === "POST" && chemin === "/report") {
    return { resume: "rapport joint", details: { fichier: req.file?.originalname || null } };
  }
  if (m === "DELETE" && chemin === "/report") return { resume: "rapport retiré", details: {} };
  if (m === "POST" && chemin === "/photos") {
    const n = Array.isArray(req.files) ? req.files.length : 0;
    return { resume: `${n || "des"} photo${n > 1 ? "s" : ""} ajoutée${n > 1 ? "s" : ""}`, details: { photos: n } };
  }
  /* Les photos ont un identifiant UUID, pas un nombre. */
  if (m === "DELETE" && /^\/photos\/[^/]+$/.test(chemin)) return { resume: "photo retirée", details: {} };
  if (m === "POST" && chemin === "/feuilles") {
    const noms = Array.isArray(req.files) ? req.files.map((f) => f.originalname) : [];
    const n = noms.length;
    return {
      resume: `${n || "des"} feuille${n > 1 ? "s" : ""} de présence signée${n > 1 ? "s" : ""} ajoutée${n > 1 ? "s" : ""}`,
      details: { feuilles: noms },
    };
  }
  if (m === "DELETE" && /^\/feuilles\/\d+$/.test(chemin)) return { resume: "feuille de présence retirée", details: {} };
  if (m === "PATCH" && chemin === "/form") {
    return { resume: "formulaire d'inscription lié modifié", details: { form_id: req.body?.form_id ?? null } };
  }
  return null;
}

/* Après une modification réussie, le journal — et la correction, le cas
   échéant — passent avant la réponse : l'écran qui se recharge aussitôt voit
   déjà l'activité en orange. */
function suivreModifications(req, res, next) {
  if (!/^\d+$/.test(String(req.params.id || "")) || req.method === "GET" || req.method === "PUT") return next();
  /* Lus maintenant : une fois dans la route, l'adresse redevient complète
     (« /12/participants ») et ne se compare plus aux chemins ci-dessus. */
  const activiteId = req.params.id;
  const chemin = req.path;
  const envoyer = res.json.bind(res);
  res.json = (corps) => {
    const quoi = res.statusCode < 400 ? modificationDe(req, chemin) : null;
    if (!quoi) return envoyer(corps);
    apresModification(req, activiteId, quoi)
      .catch((e) => console.warn("[JOURNAL] modification:", e.message))
      .finally(() => envoyer(corps));
    return res;
  };
  next();
}

function isOwner(req, activity) {
  if (req.user.role === "admin") return true;
  if (req.user.partner_id != null && req.user.role !== "coach") {
    /* Une activité animée par un coach / formateur lui est cachée, même
       rattachée à sa structure (services/activitesDeCoach.js). */
    return String(activity.partner_id) === String(req.user.partner_id)
      && !cacheeAuPartenaire(activity);
  }
  if (req.user.role === "partner") return false;
  if (req.user.role === "coach") return activity.coach_id === req.user.id;
  return true; // admin
}

/* Qui peut lire une activité. Un partenaire ne voit pas celles de ses coachs :
   du travail de ses coachs, il ne connaît que les chiffres retenus, par
   modalité (GET /dashboard/coachs) — leurs listes lui feraient recompter un
   surplus qui n'appartient qu'au coach et aux administrateurs. */
async function peutConsulter(req, activite) {
  return isOwner(req, activite);
}

/* ===== GET ACTIVITIES ===== */
router.get("/", authMiddleware, async (req, res) => {
  try {
    await validationPrete();
    await journalPret();
    /* Le role du JWT peut rester ancien jusqu'a son expiration. La liste des
       activites s'appuie donc sur le compte courant en base : un compte
       partenaire est toujours borne a son propre partenaire, meme si son
       jeton a ete emis avant une modification de role. */
    const accountResult = await pool.query(
      "SELECT role, partner_id FROM users WHERE id = $1",
      [req.user.id]
    );
    const account = accountResult.rows[0];
    const accessRole = account?.role || req.user.role;
    const linkedPartnerId = account?.partner_id ?? req.user.partner_id;

    let query = `
      SELECT ${ACTIVITY_COLUMNS},
             a.validation_origine, a.validation_motif, a.validation_le,
             a.validation_type, a.corrigee_le, a.attention_le,
             p.name AS partner_name,
             d.name AS device_name,
             u.full_name AS coach_name,
             /* Le partenaire du coach : c'est à lui que l'activité d'un coach
                est rattachée dans les chiffres, et le filtre par partenaire
                doit la retrouver de même. */
             u.partner_id AS coach_partner_id,
             /* Le partenaire peut avoir ferme l'emargement par lien et QR
                code ; ODC peut l'ouvrir pour une activite ; elle peut etre
                fermee a la main (services/emargement.js). */
             ${EMARGEMENT_ACTIF_SQL} AS emargement_actif,
             COALESCE(ap.participants_count, 0) AS participants_count,
             COALESCE(ap.personnes_distinctes, 0) AS personnes_distinctes,
             COALESCE(ph.photo_count, 0) AS photo_count,
             /* Ou en est l'envoi des attestations, sans avoir a ouvrir
                l'activite. Le denominateur est le nombre de personnes
                joignables, pas le nombre d'inscrits : une personne sans
                adresse ne recevra jamais rien, et la compter ferait afficher
                « 18 / 24 » pour un envoi pourtant termine. */
             COALESCE(att.attestations_envoyees, 0) AS attestations_envoyees,
             COALESCE(joi.participants_joignables, 0) AS participants_joignables,
             /* Combien de rapprochements attendent qu'un administrateur les
                tranche. Le badge le porte : « sous reserve » sans chiffre ne
                dit pas s'il reste deux cas ou deux cents. */
             COALESCE(rap.rapprochements_en_attente, 0) AS rapprochements_en_attente
      FROM activities a
      LEFT JOIN partners p ON a.partner_id = p.id
      LEFT JOIN devices d ON a.device_id = d.id
      LEFT JOIN users u ON a.coach_id = u.id
      /* Deux chiffres, pas un. « participants_count » compte des lignes de
         liste de presence ; « personnes_distinctes » compte des personnes.
         Un seul chiffre portait les deux sens, et personne ne pouvait dire
         lequel il lisait — c'est ce qui a rendu incomprehensible qu'une
         activite passe de 302 a 279 sans que personne ne soit parti. */
      LEFT JOIN (
        SELECT ap0.activity_id,
               COUNT(*)::int AS participants_count,
               COUNT(DISTINCT COALESCE(pa0.personne_id, -pa0.id))::int AS personnes_distinctes
        FROM activity_participants ap0
        JOIN participants pa0 ON pa0.id = ap0.participant_id
        GROUP BY ap0.activity_id
      ) ap ON ap.activity_id = a.id
      LEFT JOIN (
        SELECT ap2.activity_id, COUNT(*)::int AS participants_joignables
        FROM activity_participants ap2
        JOIN participants pa ON pa.id = ap2.participant_id
        WHERE COALESCE(TRIM(pa.email), '') <> ''
        GROUP BY ap2.activity_id
      ) joi ON joi.activity_id = a.id
      LEFT JOIN (
        SELECT activity_id, COUNT(*)::int AS attestations_envoyees
        FROM attestations_envoyees
        GROUP BY activity_id
      ) att ON att.activity_id = a.id
      LEFT JOIN (
        SELECT activity_id, COUNT(*)::int AS photo_count
        FROM activity_photos
        GROUP BY activity_id
      ) ph ON ph.activity_id = a.id
      LEFT JOIN (
        SELECT activity_id, COUNT(*)::int AS rapprochements_en_attente
        FROM rapprochements_ecartes
        WHERE tranche IS NULL
        GROUP BY activity_id
      ) rap ON rap.activity_id = a.id
    `;

    const params = [];

    const partnerScoped = accessRole === "partner" ||
      (linkedPartnerId != null && !["admin", "coach"].includes(accessRole));
    if (partnerScoped) {
      if (!linkedPartnerId) return res.json([]);
      /* Pas les activités animées par un coach / formateur, même rattachées
         à sa structure : pour le moment, il ne les voit pas. */
      query += " WHERE a.partner_id = $1" + sansActivitesDeCoach("a");
      params.push(linkedPartnerId);
    } else if (accessRole === "coach") {
      query += " WHERE a.coach_id = $1";
      params.push(req.user.id);
    }

    query += " ORDER BY a.activity_date DESC";

    /* Cette liste est la page d'accueil du travail quotidien : elle ne doit
       pas tomber parce qu'une migration de demarrage a echoue. On les rejoue
       et on reessaie une fois. Le code 42703 — colonne inconnue — compte
       autant que 42P01 : il suffit d'une colonne manquante pour que la
       requete entiere echoue, et l'ecran avec elle. */
    const schemaIncomplet = (err) => err?.code === "42P01" || err?.code === "42703";
    let result;
    try {
      result = await pool.query(query, params);
    } catch (err) {
      if (!schemaIncomplet(err)) throw err;
      await ensureAttestationsEnvoyees();
      await ensureEmargementPartenaire();
      await ensureListeTelleQuelle();
      result = await pool.query(query, params);
    }
    const pourRole = { user: { role: accessRole } };
    res.json(result.rows.map((row) => {
      /* Le coach ne lit pas de nom de partenaire, le partenaire pas de nom de
         coach (services/cloisonnementCoachs.js). */
      const ligne = cloisonner(accessRole, masquerControles(row, pourRole));
      /* Pour un partenaire : une activité de l'un de ses coachs se lit, ne se
         modifie pas. L'écran s'en sert pour la ranger à part. */
      if (partnerScoped) {
        ligne.par_un_coach = row.coach_id != null && String(row.partner_id) !== String(linkedPartnerId);
        ligne.lecture_seule = ligne.par_un_coach;
      }
      return ligne;
    }));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

/* ===== CREATE ACTIVITY ===== */
router.post("/", authMiddleware, requireWriteAccess, async (req, res) => {
  try {
    const {
      title,
      description,
      activity_date,
      date_fin,
      start_time,
      end_time,
      duration_hours,
      location,
      device_id,
      partner_id,
      participants_manual,
    } = req.body;

    if (!title || !activity_date) {
      return res.status(400).json({ error: "Titre et date requis" });
    }
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(start_time || "") || !/^([01]\d|2[0-3]):[0-5]\d$/.test(end_time || "") || end_time <= start_time) {
      return res.status(400).json({ error: "Les heures de début et de fin sont obligatoires. L'heure de fin doit être après l'heure de début." });
    }

    let resolvedPartnerId = partner_id || null;
    let resolvedDeviceId = device_id || null;
    let resolvedCoachId = null;

    if (req.user.role === "partner") {
      resolvedPartnerId = req.user.partner_id;
    } else if (req.user.role === "coach") {
      resolvedPartnerId = null;
      resolvedCoachId = req.user.id;
      resolvedDeviceId = await dispositifAutorisePourCoach(req.user.id, device_id);
    } else if (req.user.role === "admin") {
      resolvedCoachId = await coachValide(req.body.coach_id);
    }

    const resolvedMode = ["ligne", "presentiel"].includes(req.body.mode)
      ? req.body.mode
      : "presentiel";

    const result = await pool.query(
      `
      INSERT INTO activities
      (title, description, activity_date, date_fin, start_time, end_time, duration_hours, location, device_id, partner_id, created_by, participants_manual, coach_id, mode)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
      RETURNING ${ACTIVITY_RETURNING}
      `,
      [
        title,
        description,
        activity_date,
        date_fin || null,
        start_time,
        end_time,
        duration_hours || null,
        location,
        resolvedDeviceId,
        resolvedPartnerId,
        req.user.id,
        participants_manual != null && participants_manual !== "" ? Number(participants_manual) : null,
        resolvedCoachId,
        resolvedMode,
      ]
    );

    const created = result.rows[0];
    logAudit(req, "CREATE", "activities", created.id, created.title, {
      date: created.activity_date,
      heure_debut: created.start_time,
      heure_fin: created.end_time,
      mode: created.mode,
      lieu: created.location || null,
      duree_heures: created.duration_hours || null,
      participants_manuels: created.participants_manual || null,
    });
    await computeAndStoreReliability(created.id).catch((e) => console.warn("Reliability:", e.message));
    res.status(201).json(created);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

/* ===== UPDATE ACTIVITY ===== */
router.put("/:id", authMiddleware, requireWriteAccess, async (req, res) => {
  try {
    const { id } = req.params;
    const {
      title,
      description,
      activity_date,
      date_fin,
      start_time,
      end_time,
      duration_hours,
      location,
      device_id,
      partner_id,
      participants_manual,
    } = req.body;

    if (!title || !activity_date) {
      return res.status(400).json({ error: "Titre et date requis" });
    }
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(start_time || "") || !/^([01]\d|2[0-3]):[0-5]\d$/.test(end_time || "") || end_time <= start_time) {
      return res.status(400).json({ error: "Les heures de début et de fin sont obligatoires. L'heure de fin doit être après l'heure de début." });
    }

    const existing = await pool.query(
      "SELECT id, title, description, activity_date, date_fin, start_time, end_time, location, duration_hours, mode, partner_id, coach_id, device_id, participants_manual FROM activities WHERE id = $1",
      [id]
    );
    if (existing.rows.length === 0) {
      return res.status(404).json({ error: "Activite introuvable" });
    }

    if (!isOwner(req, existing.rows[0])) {
      return res.status(403).json({ error: "Acces refuse" });
    }

    const before = existing.rows[0];

    const resolvedPartnerId =
      req.user.role === "partner" ? req.user.partner_id
      : req.user.role === "coach" ? null
      : partner_id || null;

    const resolvedDeviceId =
      req.user.role === "coach"
        ? await dispositifAutorisePourCoach(req.user.id, device_id)
        : device_id || null;

    /* Seul un administrateur reaffecte une activite ; pour les autres roles le
       coach en place est conserve tel quel. */
    const resolvedCoachId =
      req.user.role === "admin"
        ? await coachValide(req.body.coach_id)
        : before.coach_id;

    const resolvedMode = ["ligne", "presentiel"].includes(req.body.mode)
      ? req.body.mode
      : "presentiel";

    const result = await pool.query(
      `
      UPDATE activities
      SET title = $1,
          description = $2,
          activity_date = $3,
          date_fin = $4,
          start_time = $5,
          end_time = $6,
          duration_hours = $7,
          location = $8,
          device_id = $9,
          partner_id = $10,
          participants_manual = $11,
          mode = $12,
          coach_id = $13
      WHERE id = $14
      RETURNING ${ACTIVITY_RETURNING}
      `,
      [
        title,
        description || null,
        activity_date,
        date_fin || null,
        start_time,
        end_time,
        duration_hours || null,
        location || null,
        resolvedDeviceId,
        resolvedPartnerId,
        participants_manual != null && participants_manual !== "" ? Number(participants_manual) : null,
        resolvedMode,
        resolvedCoachId,
        id,
      ]
    );

    const updated = result.rows[0];
    const toDate = (v) => v ? String(v).slice(0, 10) : null;
    const modifications = {};
    if (before.title !== updated.title) modifications.titre = { avant: before.title, apres: updated.title };
    if (toDate(before.activity_date) !== toDate(updated.activity_date)) modifications.date = { avant: toDate(before.activity_date), apres: toDate(updated.activity_date) };
    if (toDate(before.date_fin) !== toDate(updated.date_fin)) modifications.date_fin = { avant: toDate(before.date_fin), apres: toDate(updated.date_fin) };
    if (String(before.start_time || "").slice(0, 5) !== String(updated.start_time || "").slice(0, 5)) modifications.heure_debut = { avant: before.start_time, apres: updated.start_time };
    if (String(before.end_time || "").slice(0, 5) !== String(updated.end_time || "").slice(0, 5)) modifications.heure_fin = { avant: before.end_time, apres: updated.end_time };
    if ((before.location || null) !== (updated.location || null)) modifications.lieu = { avant: before.location || null, apres: updated.location || null };
    if ((before.mode || null) !== (updated.mode || null)) modifications.mode = { avant: before.mode, apres: updated.mode };
    if (String(before.duration_hours ?? "") !== String(updated.duration_hours ?? "")) modifications.duree_heures = { avant: before.duration_hours, apres: updated.duration_hours };
    if ((before.description || null) !== (updated.description || null)) modifications.description = { avant: before.description || null, apres: updated.description || null };
    if (String(before.device_id ?? "") !== String(updated.device_id ?? "")) modifications.dispositif = { avant: before.device_id ?? null, apres: updated.device_id ?? null };
    if (String(before.partner_id ?? "") !== String(updated.partner_id ?? "")) modifications.partenaire = { avant: before.partner_id ?? null, apres: updated.partner_id ?? null };
    if (String(before.participants_manual ?? "") !== String(updated.participants_manual ?? "")) modifications.effectif_estime = { avant: before.participants_manual ?? null, apres: updated.participants_manual ?? null };
    logAudit(req, "UPDATE", "activities", updated.id, updated.title, {
      modifications: Object.keys(modifications).length > 0 ? modifications : undefined,
      date: updated.activity_date,
    });
    await computeAndStoreReliability(updated.id).catch((e) => console.warn("Reliability:", e.message));
    /* Au journal, avec ce qui a changé. Un enregistrement sans changement
       n'est pas une correction : il ne remet pas l'activité en attente. */
    if (Object.keys(modifications).length) {
      await apresModification(req, updated.id, {
        resume: "informations de l'activité modifiées",
        details: { champs: modifications },
      }).catch((e) => console.warn("[JOURNAL] modification:", e.message));
    }
    res.json(updated);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

/* ===== CHECKLIST DE L'ACTIVITE =====
   Chaque activite porte sa liste de taches d'organisation : intitule,
   responsable, echeance et avancement. La table vit dans
   migrations/activityTasks.js ; si elle manque encore (migration de demarrage
   non passee), la route la cree puis reessaie. */
const TASK_STATUSES = ["a_faire", "en_cours", "termine"];

async function avecTableTaches(operation) {
  try {
    return await operation();
  } catch (err) {
    if (!tableAbsente(err)) throw err;
    console.warn("[TACHES] table activity_tasks absente, creation puis nouvel essai");
    await ensureActivityTasksSchema();
    return operation();
  }
}

/* Annuaire restreint aux profils internes qui peuvent porter une tache.
   Declaree avant /:id : sinon « team-members » serait pris pour un
   identifiant d'activite. */
router.get("/team-members", authMiddleware, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT id, full_name, email, role
       FROM users
       WHERE role <> 'partner'
         AND (is_active IS DISTINCT FROM false)
         AND (role IN ('admin','coach') OR COALESCE(is_team_odc, false) = true)
       ORDER BY full_name NULLS LAST, email`
    );
    res.json(result.rows);
  } catch (err) {
    console.error("[EQUIPE]", err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

router.get("/:id/tasks", authMiddleware, async (req, res) => {
  try {
    const rows = await avecTableTaches(() =>
      pool
        .query(
          `SELECT t.*, u.full_name AS assigned_name, u.email AS assigned_email
           FROM activity_tasks t
           LEFT JOIN users u ON u.id = t.assigned_to
           WHERE t.activity_id = $1
           ORDER BY t.position ASC, t.created_at ASC`,
          [req.params.id]
        )
        .then((r) => r.rows)
    );
    res.json(rows);
  } catch (err) {
    console.error("[TACHES LIST]", err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

router.post("/:id/tasks", authMiddleware, requireWriteAccess, async (req, res) => {
  try {
    const {
      title,
      description = null,
      status = "a_faire",
      assigned_to = null,
      due_date = null,
    } = req.body;
    if (!title?.trim()) return res.status(400).json({ error: "Intitulé requis" });

    const created = await avecTableTaches(() =>
      pool
        .query(
          `INSERT INTO activity_tasks
           (activity_id, title, description, status, assigned_to, due_date, created_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
          [
            req.params.id,
            title.trim(),
            description?.trim() || null,
            TASK_STATUSES.includes(status) ? status : "a_faire",
            assigned_to || null,
            due_date || null,
            req.user.id,
          ]
        )
        .then((r) => r.rows[0])
    );

    logAudit(req, "CREATE", "activity_tasks", created.id, created.title, {
      activity_id: Number(req.params.id),
      responsable: created.assigned_to,
      echeance: created.due_date,
    });
    res.status(201).json(created);
  } catch (err) {
    console.error("[TACHES CREATE]", err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

router.put("/tasks/:taskId", authMiddleware, requireWriteAccess, async (req, res) => {
  try {
    const {
      title,
      description = null,
      status = "a_faire",
      assigned_to = null,
      due_date = null,
    } = req.body;
    if (!title?.trim()) return res.status(400).json({ error: "Intitulé requis" });
    const resolvedStatus = TASK_STATUSES.includes(status) ? status : "a_faire";

    const updated = await avecTableTaches(() =>
      pool
        .query(
          `UPDATE activity_tasks
           SET title = $1, description = $2, status = $3, assigned_to = $4, due_date = $5,
               completed_at = CASE WHEN $3 = 'termine' THEN COALESCE(completed_at, NOW()) ELSE NULL END
           WHERE id = $6 RETURNING *`,
          [
            title.trim(),
            description?.trim() || null,
            resolvedStatus,
            assigned_to || null,
            due_date || null,
            req.params.taskId,
          ]
        )
        .then((r) => r.rows[0])
    );
    if (!updated) return res.status(404).json({ error: "Tâche introuvable" });

    logAudit(req, "UPDATE", "activity_tasks", updated.id, updated.title, {
      activity_id: updated.activity_id,
      statut: updated.status,
    });
    res.json(updated);
  } catch (err) {
    console.error("[TACHES UPDATE]", err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

/* Changement d'etat seul : c'est le geste le plus frequent de la checklist. */
router.patch("/tasks/:taskId/status", authMiddleware, requireWriteAccess, async (req, res) => {
  try {
    const { status } = req.body;
    if (!TASK_STATUSES.includes(status)) {
      return res.status(400).json({ error: "Statut invalide" });
    }
    const updated = await avecTableTaches(() =>
      pool
        .query(
          `UPDATE activity_tasks
           SET status = $1,
               completed_at = CASE WHEN $1 = 'termine' THEN COALESCE(completed_at, NOW()) ELSE NULL END
           WHERE id = $2 RETURNING *`,
          [status, req.params.taskId]
        )
        .then((r) => r.rows[0])
    );
    if (!updated) return res.status(404).json({ error: "Tâche introuvable" });
    res.json(updated);
  } catch (err) {
    console.error("[TACHES STATUT]", err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

router.delete("/tasks/:taskId", authMiddleware, requireWriteAccess, async (req, res) => {
  try {
    const deleted = await avecTableTaches(() =>
      pool
        .query("DELETE FROM activity_tasks WHERE id = $1 RETURNING id, title", [
          req.params.taskId,
        ])
        .then((r) => r.rows[0])
    );
    if (!deleted) return res.status(404).json({ error: "Tâche introuvable" });
    logAudit(req, "DELETE", "activity_tasks", deleted.id, deleted.title);
    res.json({ success: true });
  } catch (err) {
    console.error("[TACHES DELETE]", err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

/* ===== GET ACTIVITY DETAIL (Vue complète avec présences et formulaire) ===== */
router.get("/:id", authMiddleware, async (req, res) => {
  try {
    await validationPrete();
    await journalPret();
    await emargementPret();
    const { id } = req.params;
    const query = `
      SELECT ${ACTIVITY_COLUMNS},
             a.validation_origine, a.validation_motif, a.validation_le,
             a.validation_type, a.corrigee_le, a.attention_le,
             p.name AS partner_name,
             d.name AS device_name,
             u.full_name AS coach_name,
             ${EMARGEMENT_ACTIF_SQL} AS emargement_actif,
             ${EMARGEMENT_MOTIF_SQL} AS emargement_motif,
             COALESCE(p.emargement_actif, TRUE) AS emargement_convention,
             COALESCE(a.emargement_ouvert_par_odc, FALSE) AS emargement_ouvert_par_odc,
             COALESCE(ap.participants_count, 0) AS participants_count,
             COALESCE(ap.personnes_distinctes, 0) AS personnes_distinctes,
             COALESCE(ph.photo_count, 0) AS photo_count,
             COALESCE(att.attestations_envoyees, 0) AS attestations_envoyees,
             COALESCE(joi.participants_joignables, 0) AS participants_joignables,
             COALESCE(rap.rapprochements_en_attente, 0) AS rapprochements_en_attente
      FROM activities a
      LEFT JOIN partners p ON a.partner_id = p.id
      LEFT JOIN devices d ON a.device_id = d.id
      LEFT JOIN users u ON a.coach_id = u.id
      LEFT JOIN (
        SELECT ap0.activity_id,
               COUNT(*)::int AS participants_count,
               COUNT(DISTINCT COALESCE(pa0.personne_id, -pa0.id))::int AS personnes_distinctes
        FROM activity_participants ap0
        JOIN participants pa0 ON pa0.id = ap0.participant_id
        GROUP BY ap0.activity_id
      ) ap ON ap.activity_id = a.id
      LEFT JOIN (
        SELECT ap2.activity_id, COUNT(*)::int AS participants_joignables
        FROM activity_participants ap2
        JOIN participants pa ON pa.id = ap2.participant_id
        WHERE COALESCE(TRIM(pa.email), '') <> ''
        GROUP BY ap2.activity_id
      ) joi ON joi.activity_id = a.id
      LEFT JOIN (
        SELECT activity_id, COUNT(*)::int AS attestations_envoyees
        FROM attestations_envoyees
        GROUP BY activity_id
      ) att ON att.activity_id = a.id
      LEFT JOIN (
        SELECT activity_id, COUNT(*)::int AS photo_count
        FROM activity_photos
        GROUP BY activity_id
      ) ph ON ph.activity_id = a.id
      LEFT JOIN (
        SELECT activity_id, COUNT(*)::int AS rapprochements_en_attente
        FROM rapprochements_ecartes
        WHERE tranche IS NULL
        GROUP BY activity_id
      ) rap ON rap.activity_id = a.id
      WHERE a.id = $1
    `;

    const result = await pool.query(query, [id]);
    if (!result.rows.length) {
      return res.status(404).json({ error: "Activité introuvable" });
    }
    const activity = result.rows[0];
    if (!(await peutConsulter(req, activity))) {
      return res.status(403).json({ error: "Accès refusé" });
    }
    /* Ouverte par le partenaire d'un coach : il la lit, il n'y écrit pas. */
    activity.lecture_seule = !isOwner(req, activity);

    // Liste des inscrits / présences
    const partRes = await pool.query(
      `SELECT p.id, p.nom, p.prenom, p.email, p.telephone, p.genre, p.age_range,
              p.structure, p.statut, p.notes, p.interet_stage,
              COALESCE(ap.registered_at, p.created_at) AS registered_at,
              ae.envoye_le AS attestation_envoyee_le,
              ae.module    AS attestation_module
         FROM participants p
         JOIN activity_participants ap ON ap.participant_id = p.id
         LEFT JOIN attestations_envoyees ae
                ON ae.activity_id = ap.activity_id AND ae.participant_id = p.id
        WHERE ap.activity_id = $1
        ORDER BY p.nom, p.prenom`,
      [id]
    );

    const isOpenByDate = ouvertALaDate(activity.activity_date, activity.date_fin);
    const is_open = Boolean(activity.emargement_actif) && isOpenByDate;
    /* Pourquoi le lien est fermé, pour le dire là où on le montre : la
       fenêtre du QR code affichait un code que la page publique refusait. */
    const emargementMotif = activity.emargement_motif || (isOpenByDate ? null : "date");

    // Définition des champs du formulaire d'émargement standard
    const standardFields = [
      { key: "nom", label: "Nom de famille", type: "text", required: true, description: "Nom de famille" },
      { key: "prenom", label: "Prénom", type: "text", required: true, description: "Prénom du participant" },
      { key: "telephone", label: "Numéro de téléphone", type: "phone", required: true, description: "Contact téléphonique principal" },
      { key: "email", label: "Adresse e-mail", type: "email", required: true, description: "Pour l'envoi de l'attestation et le suivi" },
      { key: "genre", label: "Genre", type: "select", options: ["F", "H", "Autre"], required: true, description: "Indicateur de parité" },
      { key: "tranche_age", label: "Tranche d'âge", type: "select", options: ["Moins de 18 ans", "18-25 ans", "26-35 ans", "36-45 ans", "Plus de 45 ans"], required: true, description: "Tranche d'âge" },
      { key: "structure", label: "Structure / Établissement", type: "text", required: false, description: "Université, école, entreprise ou statut actuel" },
    ];

    // Formulaire personnalisé associé si configuré
    let linkedForm = null;
    let linkedFormSubmissions = [];
    if (activity.form_id) {
      const fRes = await pool.query(
        "SELECT id, title, description, slug, status, fields, settings, created_at, updated_at FROM forms WHERE id = $1",
        [activity.form_id]
      );
      if (fRes.rows.length) {
        linkedForm = fRes.rows[0];
        const subRes = await pool.query(
          "SELECT id, values, source, submitted_at FROM form_submissions WHERE form_id = $1 ORDER BY submitted_at DESC LIMIT 50",
          [activity.form_id]
        );
        linkedFormSubmissions = subRes.rows;
      }
    }

    // Soumissions / checkins reçus via audit_logs
    const checkinLogsRes = await pool.query(
      `SELECT id, user_id, action, resource_label, details, created_at
         FROM audit_logs
        WHERE resource = 'activities' AND action = 'CHECKIN' AND resource_id = $1
        ORDER BY created_at DESC LIMIT 100`,
      [String(id)]
    );

    // Photos
    const photosRes = await pool.query(
      "SELECT id, filename, mime_type, created_at FROM activity_photos WHERE activity_id = $1 ORDER BY created_at DESC",
      [id]
    );

    // Statistiques détaillées de l'activité
    const participants = partRes.rows;
    const stats = {
      total: participants.length,
      femmes: participants.filter((p) => p.genre === "F").length,
      hommes: participants.filter((p) => p.genre === "H").length,
      autres_genres: participants.filter((p) => p.genre !== "F" && p.genre !== "H").length,
      avec_email: participants.filter((p) => Boolean(p.email && p.email.trim())).length,
      avec_telephone: participants.filter((p) => Boolean(p.telephone && p.telephone.trim())).length,
      attestations_envoyees: participants.filter((p) => Boolean(p.attestation_envoyee_le)).length,
      tranches_age: {},
      structures: {},
    };
    participants.forEach((p) => {
      if (p.age_range) {
        stats.tranches_age[p.age_range] = (stats.tranches_age[p.age_range] || 0) + 1;
      }
      if (p.structure) {
        const s = p.structure.trim();
        stats.structures[s] = (stats.structures[s] || 0) + 1;
      }
    });

    res.json({
      activity: cloisonner(req.user.role, masquerControles(activity, req)),
      participants,
      form: {
        is_open,
        emargement_actif: activity.emargement_actif,
        /* 'fermee' (sur l'activité), 'convention' (réglage du partenaire),
           'date' (jour passé) ou null : ouvert. */
        emargement_motif: emargementMotif,
        emargement_convention: activity.emargement_convention,
        emargement_ouvert_par_odc: activity.emargement_ouvert_par_odc,
        checkin_url: `/checkin/${activity.id}`,
        standard_fields: standardFields,
        linked_form: linkedForm,
        linked_form_submissions: linkedFormSubmissions,
        checkin_logs: checkinLogsRes.rows,
      },
      photos: photosRes.rows,
      stats,
    });
  } catch (err) {
    console.error("[ACTIVITY DETAIL]", err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

/* ===== AJOUT MANUEL D'UN PARTICIPANT À L'ACTIVITÉ ===== */
router.post("/:id/participants", authMiddleware, requireWriteAccess, async (req, res) => {
  const { id } = req.params;
  const client = await pool.connect();
  try {
    const actRes = await client.query("SELECT id, title, partner_id, coach_id FROM activities WHERE id = $1", [id]);
    if (!actRes.rows.length) return res.status(404).json({ error: "Activité introuvable" });
    if (!isOwner(req, actRes.rows[0])) return res.status(403).json({ error: "Accès refusé" });

    await client.query("BEGIN");

    let participantId = req.body.participant_id ? Number(req.body.participant_id) : null;

    if (!participantId) {
      const { nom, prenom, email, telephone, genre, age_range, structure, statut } = req.body;
      if (!nom || !prenom) {
        await client.query("ROLLBACK");
        return res.status(400).json({ error: "Nom et prénom sont obligatoires." });
      }

      let existingP = null;
      if (email && email.trim()) {
        const eRes = await client.query("SELECT id FROM participants WHERE lower(email) = lower($1) LIMIT 1", [email.trim()]);
        if (eRes.rows.length) existingP = eRes.rows[0];
      }
      if (!existingP && telephone && telephone.trim()) {
        const tRes = await client.query("SELECT id FROM participants WHERE telephone = $1 LIMIT 1", [telephone.trim()]);
        if (tRes.rows.length) existingP = tRes.rows[0];
      }

      if (existingP) {
        participantId = existingP.id;
      } else {
        const insP = await client.query(
          `INSERT INTO participants (nom, prenom, email, telephone, genre, age_range, structure, statut)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
          [nom.trim(), prenom.trim(), email?.trim()?.toLowerCase() || null, telephone?.trim() || null, genre || null, age_range || null, structure?.trim() || null, statut || null]
        );
        participantId = insP.rows[0].id;
      }
    }

    const insAp = await client.query(
      `INSERT INTO activity_participants (activity_id, participant_id, registered_at)
       VALUES ($1, $2, NOW())
       ON CONFLICT (activity_id, participant_id) DO NOTHING
       RETURNING *`,
      [id, participantId]
    );

    await client.query("COMMIT");
    await computeAndStoreReliability(id).catch(() => {});

    logAudit(req, "ADD_PARTICIPANT", "activities", id, actRes.rows[0].title, {
      participant_id: participantId,
      existant: !req.body.nom,
    });

    res.status(201).json({ success: true, participant_id: participantId, added: insAp.rowCount > 0 });
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    console.error("[ADD PARTICIPANT TO ACTIVITY]", err);
    res.status(500).json({ error: "Erreur serveur" });
  } finally {
    client.release();
  }
});

/* ===== RETIRER UN PARTICIPANT DE L'ACTIVITÉ ===== */
router.delete("/:id/participants/:participantId", authMiddleware, requireWriteAccess, async (req, res) => {
  const { id, participantId } = req.params;
  try {
    const actRes = await pool.query("SELECT id, title, partner_id, coach_id FROM activities WHERE id = $1", [id]);
    if (!actRes.rows.length) return res.status(404).json({ error: "Activité introuvable" });
    if (!isOwner(req, actRes.rows[0])) return res.status(403).json({ error: "Accès refusé" });

    const del = await pool.query(
      "DELETE FROM activity_participants WHERE activity_id = $1 AND participant_id = $2",
      [id, participantId]
    );
    await computeAndStoreReliability(id).catch(() => {});

    logAudit(req, "REMOVE_PARTICIPANT", "activities", id, actRes.rows[0].title, {
      participant_id: Number(participantId),
    });

    res.json({ success: true, deleted: del.rowCount > 0 });
  } catch (err) {
    console.error("[REMOVE PARTICIPANT FROM ACTIVITY]", err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

/* ===== OUVRIR OU FERMER L'ÉMARGEMENT D'UNE ACTIVITÉ =====
 *
 * { ouvrir: true | false } — explicite. L'écran envoyait l'inverse de la
 * fermeture manuelle alors qu'il affichait l'état d'ensemble : sur une
 * activité dont le partenaire a fermé l'émargement, « Ouvrir » la fermait.
 * ({ fermer } reste compris, pour un onglet resté ouvert sur l'ancienne
 * version.)
 *
 * Ouvrir lève la fermeture manuelle. Si la convention du partenaire ferme
 * l'émargement, seul un administrateur peut l'ouvrir pour cette activité ;
 * le partenaire, lui, ne passe pas outre sa propre convention.
 */
router.patch("/:id/emargement", authMiddleware, requireWriteAccess, async (req, res) => {
  const { id } = req.params;
  const ouvrir = typeof req.body?.ouvrir === "boolean" ? req.body.ouvrir : !req.body?.fermer;
  try {
    await emargementPret();
    const actRes = await pool.query(
      `SELECT a.id, a.title, a.partner_id, a.coach_id,
              COALESCE(p.emargement_actif, TRUE) AS convention, p.name AS partner_name
         FROM activities a LEFT JOIN partners p ON p.id = a.partner_id
        WHERE a.id = $1`,
      [id]
    );
    if (!actRes.rows.length) return res.status(404).json({ error: "Activité introuvable" });
    const act = actRes.rows[0];
    if (!isOwner(req, act)) return res.status(403).json({ error: "Accès refusé" });

    const parOdc = ouvrir && !act.convention;
    if (parOdc && req.user.role !== "admin") {
      return res.status(403).json({
        error: "L'émargement par lien et QR code est fermé pour votre structure. Demandez à ODC de l'ouvrir pour cette activité ; en attendant, importez la liste de présence.",
        motif: "convention",
      });
    }

    const { rows } = await pool.query(
      `UPDATE activities a
          SET emargement_ferme_manuellement = $2,
              emargement_ouvert_par_odc = $3
         FROM activities a0 LEFT JOIN partners p ON p.id = a0.partner_id
        WHERE a.id = $1 AND a0.id = a.id
        RETURNING a.emargement_ferme_manuellement, a.emargement_ouvert_par_odc,
                  ${EMARGEMENT_ACTIF_SQL} AS emargement_actif,
                  ${EMARGEMENT_MOTIF_SQL} AS emargement_motif`,
      [id, !ouvrir, parOdc]
    );
    logAudit(req, "UPDATE", "activities", id, act.title, {
      action: ouvrir ? "emargement_ouvert" : "emargement_ferme",
      ...(parOdc ? { malgre_convention: act.partner_name || true } : {}),
    });
    res.json({ success: true, ...rows[0] });
  } catch (err) {
    console.error("[TOGGLE EMARGEMENT]", err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

/* Marquer une activité à corriger : repère rouge dans la liste, sans changer
   son statut de réalisation ou sa validation officielle.

   Réservé aux administrateurs : c'est le signalement d'ODC. Le partenaire ne
   le pose pas et ne l'enlève pas — sa correction le lève, et remet
   l'activité en attente de validation (services/journalActivite.js). */
router.patch("/:id/attention", authMiddleware, requireAdmin, async (req, res) => {
  const { id } = req.params;
  const { needs_attention, attention_comment } = req.body;
  if (typeof needs_attention !== "boolean") {
    return res.status(400).json({ error: "Le repère doit être activé ou retiré." });
  }
  if (attention_comment !== undefined && typeof attention_comment !== "string") {
    return res.status(400).json({ error: "Le commentaire doit être du texte." });
  }
  const comment = attention_comment === undefined ? null : attention_comment.trim().slice(0, 1000);
  if (needs_attention && !comment) {
    return res.status(400).json({ error: "Explique pourquoi l'activité est à corriger avant de la signaler." });
  }
  try {
    const a = needs_attention ? await signaler(req, id, comment) : await retirerSignalement(req, id);
    if (!a) return res.status(404).json({ error: "Activité introuvable" });
    logAudit(req, "UPDATE", "activities", Number(id), a.title, {
      action: needs_attention ? "needs_attention" : "attention_resolved",
      motif: needs_attention ? comment : undefined,
    });
    res.json({ success: true, needs_attention: a.needs_attention, attention_comment: a.attention_comment });
  } catch (err) {
    console.error("[ACTIVITY ATTENTION FLAG]", err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

/* ===== ASSOCIER UN FORMULAIRE DYNAMIQUE ===== */
router.patch("/:id/form", authMiddleware, requireWriteAccess, async (req, res) => {
  const { id } = req.params;
  const form_id = req.body.form_id ? Number(req.body.form_id) : null;
  try {
    const actRes = await pool.query("SELECT id, title, partner_id, coach_id FROM activities WHERE id = $1", [id]);
    if (!actRes.rows.length) return res.status(404).json({ error: "Activité introuvable" });
    if (!isOwner(req, actRes.rows[0])) return res.status(403).json({ error: "Accès refusé" });

    await pool.query("UPDATE activities SET form_id = $1 WHERE id = $2", [form_id, id]);
    res.json({ success: true, form_id });
  } catch (err) {
    console.error("[LINK FORM]", err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

/* ===== EXPORT LISTE PRESENCES PAR ACTIVITE ===== */
/* ===== PARTICIPANTS D'UNE ACTIVITE =====
   Le nom est trace sur l'attestation : avant d'en envoyer cinquante, il faut
   pouvoir relire la liste. Elle n'existait qu'en export tableur, ce qui oblige
   a quitter la plateforme pour verifier une orthographe. */
router.get("/:id/participants", authMiddleware, async (req, res) => {
  try {
    const { id } = req.params;
    const actRes = await pool.query(
      "SELECT id, title, partner_id, coach_id FROM activities WHERE id = $1",
      [id]
    );
    if (!actRes.rows.length) return res.status(404).json({ error: "Activité introuvable" });
    if (!(await peutConsulter(req, actRes.rows[0]))) return res.status(403).json({ error: "Accès refusé" });

    const r = await pool.query(
      `SELECT p.id, p.nom, p.prenom, p.email,
              ae.envoye_le AS attestation_envoyee_le,
              ae.module    AS attestation_module
         FROM participants p
         JOIN activity_participants ap ON ap.participant_id = p.id
         LEFT JOIN attestations_envoyees ae
                ON ae.activity_id = ap.activity_id AND ae.participant_id = p.id
        WHERE ap.activity_id = $1
        ORDER BY p.nom, p.prenom`,
      [id]
    );
    res.json(r.rows);
  } catch (err) {
    console.error("[ACTIVITE PARTICIPANTS]", err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

router.get("/:id/participants/export", authMiddleware, async (req, res) => {
  try {
    const XLSX = require("xlsx");
    const { id } = req.params;

    const actRes = await pool.query(
      `SELECT a.title, a.activity_date, a.partner_id, a.coach_id, a.list_export_name, p.name AS partner_name
       FROM activities a LEFT JOIN partners p ON p.id = a.partner_id
       WHERE a.id = $1`,
      [id]
    );
    if (!actRes.rows.length) return res.status(404).json({ error: "Activite introuvable" });

    const activity = actRes.rows[0];

    if (req.user.role === "viewer") {
      return res.status(403).json({ error: "Accès refusé" });
    }
    if (!(await peutConsulter(req, activity))) {
      return res.status(403).json({ error: "Accès refusé" });
    }

    const partRes = await pool.query(
      `SELECT p.prenom, p.nom, p.telephone, p.email, p.genre, p.age_range, p.structure
       FROM participants p
       JOIN activity_participants ap ON ap.participant_id = p.id
       WHERE ap.activity_id = $1
       ORDER BY p.nom, p.prenom`,
      [id]
    );

    const rows = partRes.rows.map((p) => ({
      "Prenom": p.prenom || "",
      "Nom": p.nom || "",
      "Telephone": p.telephone || "",
      "Email": p.email || "",
      "Genre": p.genre === "F" ? "Femme" : p.genre === "H" ? "Homme" : p.genre || "",
      "Tranche d'age": p.age_range || "",
      "Structure / Etablissement": p.structure || "",
    }));

    const ws = XLSX.utils.json_to_sheet(
      rows.length > 0
        ? rows
        : [{ "Prenom": "", "Nom": "", "Telephone": "", "Email": "", "Genre": "", "Tranche d'age": "", "Structure / Etablissement": "" }]
    );
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Presences");
    const buf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });

    const safeName = activity.title.replace(/[^a-z0-9]/gi, "_").toLowerCase();
    /* Nom personnalisé si défini, sinon nom auto-généré. */
    const filename = activity.list_export_name
      ? (activity.list_export_name.toLowerCase().endsWith(".xlsx")
          ? activity.list_export_name
          : activity.list_export_name + ".xlsx")
      : `presences_${safeName}_${activity.activity_date}.xlsx`;

    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.send(buf);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

/* ===== SUPPRIMER LA LISTE DE PARTICIPANTS ===== */
router.delete("/:id/participants", authMiddleware, requireWriteAccess, async (req, res) => {
  const { id } = req.params;
  try {
    const actRes = await pool.query(
      "SELECT partner_id, coach_id FROM activities WHERE id = $1",
      [id]
    );
    if (!actRes.rows.length) return res.status(404).json({ error: "Activité introuvable" });
    if (!isOwner(req, actRes.rows[0])) return res.status(403).json({ error: "Accès refusé" });

    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const del = await client.query(
        "DELETE FROM activity_participants WHERE activity_id = $1",
        [id]
      );
      await client.query(
        "UPDATE activities SET participants_manual = NULL WHERE id = $1",
        [id]
      );
      await client.query("COMMIT");
      await computeAndStoreReliability(id).catch((e) => console.warn("Reliability:", e.message));
      res.json({ deleted: del.rowCount });
    } catch (txErr) {
      await client.query("ROLLBACK");
      throw txErr;
    } finally {
      client.release();
    }
  } catch (err) {
    console.error("[PARTICIPANTS DELETE]", err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

/* ===== APERCU D'UNE ATTESTATION =====
   Envoyer cent attestations sans en avoir vu une seule est un pari. Cette
   route rend le document tel qu'il partira, avec le premier participant de
   l'activite — ou un nom d'exemple si la liste est vide. */
router.get("/:id/attestation-apercu", authMiddleware, requireWriteAccess, async (req, res) => {
  try {
    const { id } = req.params;
    const actRes = await pool.query(
      `SELECT ${ACTIVITY_COLUMNS}, p.name AS partner_name, d.name AS device_name, u.full_name AS coach_name
       FROM activities a
       LEFT JOIN partners p ON p.id = a.partner_id
       LEFT JOIN devices  d ON d.id  = a.device_id
       LEFT JOIN users    u ON u.id  = a.coach_id
       WHERE a.id = $1`,
      [id]
    );
    if (!actRes.rows.length) return res.status(404).json({ error: "Activité introuvable" });

    const activity = actRes.rows[0];
    if (!isOwner(req, activity)) return res.status(403).json({ error: "Accès refusé" });

    const partRes = await pool.query(
      `SELECT p.nom, p.prenom
       FROM participants p
       JOIN activity_participants ap ON ap.participant_id = p.id
       WHERE ap.activity_id = $1
       ORDER BY p.nom, p.prenom
       LIMIT 1`,
      [id]
    );

    const participant = partRes.rows[0] || { prenom: "Prénom", nom: "Nom du participant" };
    const pdf = await attestationPourActivite({ participant, activity, module: req.query.module });

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", 'inline; filename="attestation-apercu.pdf"');
    /* Sans en-tete, le navigateur applique sa propre heuristique et peut
       garder ce PDF : on a alors beau corriger la maquette et redeployer,
       l'apercu continue d'afficher l'ancien document. Un document nominatif
       n'a de toute facon rien a faire dans un cache partage. */
    res.setHeader("Cache-Control", "no-store");
    res.send(pdf);
  } catch (err) {
    console.error("[ATTESTATION APERCU]", err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

/* ===== REMETTRE UNE ATTESTATION DANS LES RESTANTS =====
 *
 * Une attestation partie a une adresse fautive n'est jamais arrivee. La trace
 * dit pourtant « recue », et cette trace est ce qui empeche un second envoi :
 * la personne serait donc definitivement privee de son document, alors que
 * c'est precisement le cas ou il faut le renvoyer.
 *
 * On efface la trace pour ce couple (activite, personne) : elle repart dans
 * les restants et sera servie au prochain envoi, a sa nouvelle adresse. Rien
 * n'est expedie ici — l'envoi reste une action explicite.
 */
router.delete("/:id/attestations-envoyees/:participantId", authMiddleware, requireWriteAccess, async (req, res) => {
  try {
    const { id, participantId } = req.params;

    const actRes = await pool.query(
      `SELECT ${ACTIVITY_COLUMNS} FROM activities a WHERE a.id = $1`,
      [id]
    );
    if (!actRes.rows.length) return res.status(404).json({ error: "Activité introuvable" });
    if (!isOwner(req, actRes.rows[0])) return res.status(403).json({ error: "Accès refusé" });

    const r = await pool.query(
      `DELETE FROM attestations_envoyees
        WHERE activity_id = $1 AND participant_id = $2
        RETURNING email, module, envoye_le`,
      [id, participantId]
    );
    if (!r.rows.length) {
      return res.status(404).json({ error: "Aucun envoi enregistré pour cette personne." });
    }

    /* Ce que l'on efface est une preuve d'envoi : le journal la conserve. */
    logAudit(req, "DELETE", "attestations_envoyees", Number(participantId), actRes.rows[0].title, {
      adresse_utilisee: r.rows[0].email,
      module: r.rows[0].module,
      envoye_le: r.rows[0].envoye_le,
      motif: "adresse corrigée, attestation à renvoyer",
    });

    res.json({ ok: true });
  } catch (err) {
    if (tableAbsente(err)) return res.status(404).json({ error: "Aucun envoi enregistré." });
    console.error("[ATTESTATION A RENVOYER]", err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

/**
 * Retirer une personne d'une activite.
 *
 * Signale depuis le terrain : quelqu'un a recu une attestation pour une
 * session qu'il n'a jamais suivie. Un nom porte par deux femmes, une ligne de
 * feuille de presence sans coordonnees, et l'import a reconnu la fiche deja
 * enregistree de l'autre. Le document est parti a son adresse, sous son nom.
 *
 * Il fallait pouvoir la sortir de cette activite. On ne le pouvait pas : la
 * seule route qui supprimait des inscriptions les supprimait toutes. Reparer
 * une ligne demandait de vider la liste entiere et de la reimporter — ce qui
 * recreait le meme rattachement.
 *
 * La fiche n'est pas touchee : elle garde ses autres formations. Seule la
 * ligne de presence de cette activite-ci s'en va, et le journal en garde de
 * quoi la remettre — la trace a la meme forme que celle des retraits de
 * doublons, donc le panneau « inscriptions retirees » la propose deja.
 */
router.delete("/:id/participants/:participantId", authMiddleware, requireWriteAccess, async (req, res) => {
  try {
    const { id, participantId } = req.params;

    const actRes = await pool.query(
      `SELECT ${ACTIVITY_COLUMNS} FROM activities a WHERE a.id = $1`,
      [id]
    );
    if (!actRes.rows.length) return res.status(404).json({ error: "Activité introuvable" });
    if (!isOwner(req, actRes.rows[0])) return res.status(403).json({ error: "Accès refusé" });

    /* On relit la fiche avant de la detacher : le journal doit porter de quoi
       reconnaitre la personne, pas seulement un numero. */
    const { rows: fiches } = await pool.query(
      "SELECT id, nom, prenom, email, telephone, structure FROM participants WHERE id = $1",
      [participantId]
    );
    if (!fiches.length) return res.status(404).json({ error: "Fiche introuvable." });
    const fiche = fiches[0];

    const r = await pool.query(
      "DELETE FROM activity_participants WHERE activity_id = $1 AND participant_id = $2",
      [id, participantId]
    );
    if (!r.rowCount) {
      return res.status(404).json({ error: "Cette personne n'est pas inscrite à cette activité." });
    }

    /* Le motif vient de l'appelant : « ne s'est jamais inscrite » et
       « inscription en double » ne se relisent pas de la meme facon six mois
       plus tard. */
    const motif = String(req.body?.motif || "").trim()
      || "retirée de l'activité à la main";

    logAudit(
      req, "DELETE", "activity_participants", `${id}:${participantId}`,
      `${fiche.prenom || ""} ${fiche.nom || ""}`.trim() || null,
      {
        motif,
        activite_id: Number(id),
        activite: actRes.rows[0].title,
        participant_id: Number(participantId),
        fiche: {
          nom: fiche.nom, prenom: fiche.prenom,
          email: fiche.email, telephone: fiche.telephone,
        },
      }
    );

    /* L'effectif a change : le score de fiabilite le suit. */
    computeAndStoreReliability(id).catch((e) =>
      console.warn("[RETRAIT INSCRIPTION] fiabilité:", e.message)
    );

    res.json({
      retiree: true,
      participant: `${fiche.prenom || ""} ${fiche.nom || ""}`.trim(),
      /* La fiche existe toujours : le dire evite la crainte d'avoir supprime
         quelqu'un de la base. */
      fiche_conservee: true,
    });
  } catch (err) {
    console.error("[RETRAIT INSCRIPTION]", err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

/* ===== SEND ATTESTATIONS ===== */
/* L'envoi des attestations est réservé aux administrateurs : un partenaire
   ou un coach ne les envoie pas lui-même, même pour ses propres activités. */
router.post("/:id/send-attestations", authMiddleware, requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;

    const actRes = await pool.query(
      `SELECT ${ACTIVITY_COLUMNS}, p.name AS partner_name, d.name AS device_name, u.full_name AS coach_name
       FROM activities a
       LEFT JOIN partners p ON p.id = a.partner_id
       LEFT JOIN devices  d ON d.id  = a.device_id
       LEFT JOIN users    u ON u.id  = a.coach_id
       WHERE a.id = $1`,
      [id]
    );
    if (!actRes.rows.length) {
      return res.status(404).json({ error: "Activité introuvable" });
    }
    const activity = actRes.rows[0];

    if (!isOwner(req, activity)) {
      return res.status(403).json({ error: "Accès refusé" });
    }

    const partRes = await pool.query(
      `SELECT p.id, p.nom, p.prenom, p.email
       FROM participants p
       JOIN activity_participants ap ON ap.participant_id = p.id
       WHERE ap.activity_id = $1
       ORDER BY p.nom, p.prenom`,
      [id]
    );

    /* Le meme intitule sert au document et au message qui le porte : les voir
       diverger serait deroutant pour le destinataire. */
    const intitule = moduleRetenu(activity, req.body?.module);

    const participants = partRes.rows;
    const withoutEmail = participants.filter((p) => !p.email);

    /* Meme garde-fou que pour les campagnes : une adresse dont le domaine
       n'existe pas n'est jamais presentee au service d'envoi. Le rebond ne
       ferait pas arriver l'attestation, et il compterait contre la reputation
       du compte — ce qui, lui, empeche les envois suivants d'arriver. */
    const { retenus, rejetes } = await trierAdresses(
      participants.filter((p) => p.email).map((p) => ({ email: p.email, nom: `${p.prenom} ${p.nom}`, participant: p }))
    );
    const joignables = new Set(retenus.map((d) => d.email));
    const withEmail = participants.filter((p) => p.email && joignables.has(String(p.email).trim().toLowerCase()));
    const injoignables = rejetes.map((d) => ({ email: d.email, explication: d.explication }));

    /* Ceux qui l'ont deja recue ne la recoivent pas deux fois. Renvoyer le
       meme document a la meme personne est au mieux desagreable, au pire pris
       pour du spam par sa messagerie — et cela compte contre la reputation du
       compte d'expedition. */
    const { rows: dejaRecues } = await pool.query(
      "SELECT participant_id FROM attestations_envoyees WHERE activity_id = $1",
      [id]
    );
    const dejaServis = new Set(dejaRecues.map((r) => r.participant_id));
    const dejaEnvoyees = withEmail.filter((p) => dejaServis.has(p.id)).length;
    const destinataires = withEmail.filter((p) => !dejaServis.has(p.id));

    if (destinataires.length === 0) {
      return res.status(200).json({
        sent: 0,
        skipped: withoutEmail.length,
        deja_envoyees: dejaEnvoyees,
        injoignables,
        message: dejaEnvoyees
          ? `Tout le monde a déjà reçu son attestation pour cette activité (${dejaEnvoyees}).`
          : injoignables.length
            ? `Aucune adresse joignable : ${injoignables.length} adresse(s) invalide(s) ou dont le domaine n'existe pas.`
            : "Aucun participant avec adresse email.",
      });
    }

    let sent = 0;
    const errors = [];

    for (const participant of destinataires) {
      try {
        const pdfBuffer = await attestationPourActivite({ participant, activity, module: intitule });

        const fullName =
          [participant.prenom, participant.nom].filter(Boolean).join(" ") ||
          participant.email;

        const safeName = (activity.title || "activite")
          .replace(/[^a-z0-9]/gi, "_")
          .toLowerCase();

        const tpl = await getTemplate("attestation");
        const tplVars = {
          nom: fullName,
          activite: intitule,
          date: activity.activity_date ? new Date(activity.activity_date).toLocaleDateString("fr-FR") : "",
          partenaire: activity.partner_name || activity.coach_name || "",
          /* Qui a animé. Sans cette phrase, quelqu'un formé par un partenaire
             reçoit un message d'Orange Digital Center pour une séance qu'il
             n'associe à personne — c'est exactement ce qui a fait écrire deux
             bénéficiaires persuadés de n'avoir jamais suivi la formation. */
          organisateur: phraseOrganisateur(activity.partner_name || activity.coach_name),
          dispositif: activity.device_name || "",
          duree: activity.duration_hours ? `${activity.duration_hours}h` : "",
        };
        /* La fiche de la seance dans le message : seulement ce qui est
           renseigne. Voir « blocDetails ». */
        tplVars.details = blocDetails(tplVars);
        tplVars.signalement = lienSignalement(tplVars);

        await sendEmail({
          toEmail: participant.email,
          toName: fullName,
          subject: renderTemplate(tpl.subject, tplVars),
          html: composerEmail(tpl, tplVars),
          text:
            `Bonjour ${fullName},\n\n` +
            `Veuillez trouver ci-joint votre attestation de participation à "${intitule}".\n` +
            ((activity.partner_name || activity.coach_name)
              ? `Cette formation a été animée par ${activity.partner_name || activity.coach_name}, en partenariat avec Orange Digital Center.\n`
              : "") +
            `\n— ODC Sénégal`,
          attachments: [
            {
              filename: `attestation_${safeName}.pdf`,
              content: pdfBuffer,
              contentType: "application/pdf",
            },
          ],
        });

        /* Trace posee apres l'envoi, jamais avant : si l'expedition echoue,
           la personne doit rester dans la liste des restants. */
        await pool.query(
          `INSERT INTO attestations_envoyees (activity_id, participant_id, email, module)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT (activity_id, participant_id) DO NOTHING`,
          [id, participant.id, participant.email, intitule]
        );

        /* Une trace par destinataire, au journal.
         *
         * Elle manquait. Une beneficiaire a ecrit qu'elle avait recu une
         * attestation pour une session qu'elle n'avait pas suivie : impossible
         * de retrouver cet envoi, ni de savoir qui d'autre etait dans le meme
         * lot. L'ecran par participant journalisait ses envois depuis
         * toujours ; celui-ci, jamais — et c'est pourtant lui qui sert pour
         * une seance entiere, donc celui qui touche le plus de monde d'un
         * coup.
         *
         * L'adresse figure dans la trace parce que c'est elle qu'on cherche
         * quand quelqu'un ecrit : on part d'une adresse, pas d'un numero de
         * fiche. */
        logAudit(
          req, "SEND", "attestations_envoyees", participant.id,
          `${fullName} — ${participant.email}`,
          {
            motif: "attestation envoyée depuis l'activité",
            activite_id: Number(id),
            activite: activity.title,
            module: intitule,
            adresse_utilisee: participant.email,
          }
        );

        sent++;
      } catch (err) {
        console.error(`Attestation error for ${participant.email}:`, err.message);
        errors.push(participant.email);
      }
    }

    /* Et un releve du lot : « qui a lance cet envoi, quand, sur quelle
       activite, combien de personnes ». Sans lui, il faudrait recoller les
       traces individuelles une par une pour repondre a cette question. */
    logAudit(req, "SEND", "activities", Number(id), activity.title, {
      motif: "envoi groupé d'attestations",
      module: intitule,
      envoyees: sent,
      sans_adresse: withoutEmail.length,
      deja_recues: dejaEnvoyees,
      injoignables: injoignables.length,
      echecs: errors.length,
    });

    res.json({
      sent,
      skipped: withoutEmail.length,
      deja_envoyees: dejaEnvoyees,
      injoignables,
      errors: errors.length > 0 ? errors : undefined,
      message:
        `${sent} attestation(s) envoyée(s)` +
        (dejaEnvoyees > 0 ? `, ${dejaEnvoyees} déjà reçue(s) auparavant` : "") +
        (withoutEmail.length > 0 ? `, ${withoutEmail.length} ignorée(s) (pas d'email)` : "") +
        (injoignables.length > 0 ? `, ${injoignables.length} adresse(s) injoignable(s)` : "") +
        ".",
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

/* ===== UPLOAD RAPPORT ===== */
router.post("/:id/report", authMiddleware, requireWriteAccess, reportUpload.single("report"), async (req, res) => {
  try {
    const { id } = req.params;
    if (!req.file) return res.status(400).json({ error: "Fichier requis" });

    const actRes = await pool.query(
      "SELECT id, partner_id, coach_id FROM activities WHERE id = $1",
      [id]
    );
    if (!actRes.rows.length) return res.status(404).json({ error: "Activité introuvable" });

    if (!isOwner(req, actRes.rows[0])) {
      return res.status(403).json({ error: "Accès refusé" });
    }

    await pool.query(
      "UPDATE activities SET report_filename = $1, report_data = $2 WHERE id = $3",
      [req.file.originalname, req.file.buffer, id]
    );
    await computeAndStoreReliability(id).catch((e) => console.warn("Reliability:", e.message));

    res.json({ success: true, filename: req.file.originalname });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

/* ===== TÉLÉCHARGER RAPPORT ===== */
router.get("/:id/report", authMiddleware, async (req, res) => {
  try {
    const { id } = req.params;

    // Sélectionner les métadonnées d'abord pour éviter de charger le BYTEA inutilement
    const metaRes = await pool.query(
      "SELECT report_filename, partner_id, coach_id, octet_length(report_data) AS data_size FROM activities WHERE id = $1",
      [id]
    );
    if (!metaRes.rows.length) return res.status(404).json({ error: "Activité introuvable" });

    const meta = metaRes.rows[0];
    if (!meta.data_size) return res.status(404).json({ error: "Aucun rapport disponible" });

    if (req.user.role === "viewer") return res.status(403).json({ error: "Accès refusé" });
    if (!(await peutConsulter(req, meta))) return res.status(403).json({ error: "Accès refusé" });

    // Charger les données binaires seulement si autorisé
    const dataRes = await pool.query(
      "SELECT report_data FROM activities WHERE id = $1",
      [id]
    );
    const rawData = dataRes.rows[0]?.report_data;
    if (!rawData) return res.status(404).json({ error: "Aucun rapport disponible" });

    const buffer = Buffer.isBuffer(rawData) ? rawData : Buffer.from(rawData);

    const filename = meta.report_filename
      ? (meta.report_filename.toLowerCase().endsWith(".pdf") ? meta.report_filename : meta.report_filename + ".pdf")
      : "rapport.pdf";
    const disposition = req.query.inline === "1" ? "inline" : "attachment";

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `${disposition}; filename="${encodeURIComponent(filename)}"`);
    res.setHeader("Content-Length", buffer.length);
    res.setHeader("Cache-Control", "no-store");
    res.end(buffer);
  } catch (err) {
    console.error("[REPORT]", err);
    if (!res.headersSent) res.status(500).json({ error: "Erreur serveur" });
  }
});

/* ===== SUPPRIMER RAPPORT ===== */
/* ===== RENVOYER POUR VALIDATION =====
   Une déclaration rejetée, une fois corrigée, revient dans la file des
   administrateurs à la demande de son partenaire. Rien d'autre ne change : il
   faudra toujours qu'un administrateur la valide. */
/* L'historique de l'activité : décisions d'ODC et modifications, avec leur
   auteur et ce qui a changé. Réservé aux administrateurs. */
router.get("/:id/journal", authMiddleware, requireAdmin, async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: "Activité invalide" });
    res.json({ evenements: await lireJournal(id) });
  } catch (err) {
    console.error("[JOURNAL ACTIVITE]", err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

router.post("/:id/resoumettre", authMiddleware, requireWriteAccess, async (req, res) => {
  try {
    await validationPrete();
    await journalPret();
    const { id } = req.params;
    const actRes = await pool.query(
      "SELECT id, title, partner_id, coach_id, reliability_status FROM activities WHERE id = $1",
      [id]
    );
    const activite = actRes.rows[0];
    if (!activite) return res.status(404).json({ error: "Activité introuvable" });
    if (!isOwner(req, activite)) return res.status(403).json({ error: "Accès refusé" });
    if (activite.reliability_status !== "rejetee") {
      return res.status(409).json({ error: "Seule une déclaration rejetée peut être renvoyée." });
    }
    /* Renvoyer sans rien corriger effaçait le rouge et, avec lui, le
       commentaire d'ODC. Ce n'est plus possible : c'est la correction
       elle-même — un champ, la liste, le rapport — qui remet l'activité en
       attente de validation. */
    return res.status(409).json({
      error: "Corrigez l'activité : dès votre première correction, elle repasse en attente de validation.",
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

router.delete("/:id/report", authMiddleware, requireWriteAccess, async (req, res) => {
  try {
    const { id } = req.params;

    const actRes = await pool.query(
      "SELECT id, title, partner_id, coach_id FROM activities WHERE id = $1",
      [id]
    );
    if (!actRes.rows.length) return res.status(404).json({ error: "Activité introuvable" });

    const activity = actRes.rows[0];
    if (!isOwner(req, activity)) {
      return res.status(403).json({ error: "Accès refusé" });
    }

    await pool.query(
      "UPDATE activities SET report_filename = NULL, report_data = NULL WHERE id = $1",
      [id]
    );
    await computeAndStoreReliability(id).catch((e) => console.warn("Reliability:", e.message));

    logAudit(req, "UPDATE", "activities", id, activity.title, {
      action: "report_delete",
    });
    res.json({ success: true });
  } catch (err) {
    console.error("[REPORT DELETE]", err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

/* ===== RENOMMER UN FICHIER (rapport PDF ou export liste) =====
   Permet à l'utilisateur de personnaliser le nom du fichier téléchargé.
   field: "report" → met à jour report_filename
   field: "list"   → met à jour list_export_name (utilisé par /participants/export) */
router.patch("/:id/rename-file", authMiddleware, requireWriteAccess, async (req, res) => {
  try {
    const { id } = req.params;
    const { field, filename } = req.body;

    if (!field || !["report", "list"].includes(field)) {
      return res.status(400).json({ error: "Champ invalide" });
    }
    if (!filename || typeof filename !== "string" || filename.trim().length === 0) {
      return res.status(400).json({ error: "Nom de fichier requis" });
    }

    /* Sécuriser le nom : pas de chemin, pas de caractères spéciaux. */
    const safeName = filename.trim().replace(/[\/\\:*?"<>|]/g, "_").slice(0, 200);

    const actRes = await pool.query(
      "SELECT id, title, partner_id, coach_id FROM activities WHERE id = $1",
      [id]
    );
    if (!actRes.rows.length) return res.status(404).json({ error: "Activité introuvable" });
    if (!isOwner(req, actRes.rows[0])) {
      return res.status(403).json({ error: "Accès refusé" });
    }

    if (field === "report") {
      /* Ajouter l'extension .pdf si absente. */
      const finalName = safeName.toLowerCase().endsWith(".pdf") ? safeName : safeName + ".pdf";
      await pool.query(
        "UPDATE activities SET report_filename = $1 WHERE id = $2",
        [finalName, id]
      );
      logAudit(req, "UPDATE", "activities", id, actRes.rows[0].title, {
        action: "report_rename",
        new_name: finalName,
      });
      res.json({ success: true, filename: finalName });
    } else {
      /* Pour la liste : ajouter .xlsx si absent. */
      const finalName = safeName.toLowerCase().endsWith(".xlsx") ? safeName : safeName + ".xlsx";
      await pool.query(
        "UPDATE activities SET list_export_name = $1 WHERE id = $2",
        [finalName, id]
      );
      logAudit(req, "UPDATE", "activities", id, actRes.rows[0].title, {
        action: "list_rename",
        new_name: finalName,
      });
      res.json({ success: true, filename: finalName });
    }
  } catch (err) {
    console.error("[RENAME FILE]", err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

/* ===== DELETE ACTIVITY ===== */

/* ===== GÉNÉRATION DE RAPPORT =====
   Génère un PDF directement depuis les données de l'activité (participants,
   statistiques, checklist...). L'utilisateur peut joindre un rapport de
   référence (PDF) : le système modifiera directement ce PDF en remplaçant
   les données (dates, nombres, contacts) par celles de l'activité.
   Le résultat remplace tout rapport précédent dans report_data. */
/* Générer un rapport depuis les données : réservé aux administrateurs. Les
   partenaires et coachs gardent le dépôt de leur propre PDF (POST /:id/report). */
router.post("/:id/generate-report", authMiddleware, requireAdmin, reportUpload.single("reference"), async (req, res) => {
  try {
    const { id } = req.params;
    const reportType = req.body?.report_type || "rapport_synthese";

    if (!REPORT_TYPES[reportType]) {
      return res.status(400).json({ error: "Type de rapport invalide" });
    }

    const actRes = await pool.query(
      "SELECT id, title, partner_id, coach_id FROM activities WHERE id = $1",
      [id]
    );
    if (!actRes.rows.length)
      return res.status(404).json({ error: "Activité introuvable" });

    if (!isOwner(req, actRes.rows[0])) {
      return res.status(403).json({ error: "Accès refusé" });
    }

    /* Le buffer du PDF de référence est passé directement au générateur
       qui modifiera le PDF en place. */
    const referenceBuffer = req.file?.buffer || null;

    const { buffer, filename, referenceApplied } = await generateActivityReport(id, reportType, referenceBuffer);

    await pool.query(
      "UPDATE activities SET report_filename = $1, report_data = $2 WHERE id = $3",
      [filename, buffer, id]
    );
    await computeAndStoreReliability(id).catch((e) =>
      console.warn("Reliability:", e.message)
    );

    logAudit(req, "UPDATE", "activities", id, actRes.rows[0].title, {
      action: "report_generate",
      report_type: reportType,
      has_reference: referenceApplied,
    });

    res.json({
      success: true,
      filename,
      report_type: reportType,
      report_label: REPORT_TYPES[reportType],
      has_reference: referenceApplied,
    });
  } catch (err) {
    console.error("[REPORT GENERATE]", err);
    res.status(500).json({ error: "Erreur lors de la génération du rapport" });
  }
});

/* ===== DELETE ACTIVITY ===== */
router.delete("/:id", authMiddleware, requireWriteAccess, async (req, res) => {
  try {
    const { id } = req.params;

    await journalPret();
    const existing = await pool.query(
      "SELECT id, title, activity_date, partner_id, coach_id, reliability_status, corrigee_le, needs_attention FROM activities WHERE id = $1",
      [id]
    );
    if (existing.rows.length === 0) {
      return res.status(404).json({ error: "Activite introuvable" });
    }

    if (!isOwner(req, existing.rows[0])) {
      return res.status(403).json({ error: "Acces refuse" });
    }

    /* Supprimer une activité signalée ou rejetée effacerait le commentaire
       d'ODC avec elle : le partenaire la corrige, il ne la supprime pas. */
    if (req.user.role !== "admin"
        && (existing.rows[0].reliability_status === "rejetee" || existing.rows[0].corrigee_le
            || existing.rows[0].needs_attention)) {
      return res.status(403).json({
        error: "Cette activité a été signalée ou rejetée par ODC : corrigez-la plutôt que de la supprimer. Seul un administrateur peut la supprimer.",
      });
    }

    const deletedActivity = existing.rows[0];

    // Activités qui pointaient vers celle-ci comme doublon potentiel : leur
    // fiabilité doit être recalculée une fois cette activité supprimée.
    const dependentRes = await pool.query(
      "SELECT id FROM activities WHERE duplicate_of = $1",
      [id]
    );

    const client = await pool.connect();
    let result;
    try {
      await client.query("BEGIN");
      await client.query("DELETE FROM activity_participants WHERE activity_id = $1", [id]);
      result = await client.query("DELETE FROM activities WHERE id = $1 RETURNING id", [id]);
      await client.query("COMMIT");
    } catch (txErr) {
      await client.query("ROLLBACK");
      throw txErr;
    } finally {
      client.release();
    }

    logAudit(req, "DELETE", "activities", id, deletedActivity.title, {
      date: deletedActivity.activity_date,
      partner_id: deletedActivity.partner_id,
    });
    for (const dep of dependentRes.rows) {
      await computeAndStoreReliability(dep.id).catch((e) => console.warn("Reliability:", e.message));
    }
    res.json({ success: true, id: result.rows[0].id });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

/* ===== PHOTOS D'ACTIVITÉ ===== */

/* Liste des métadonnées (sans BYTEA) */
router.get("/:id/photos", authMiddleware, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT id, filename, mime_type, uploaded_by, created_at
       FROM activity_photos WHERE activity_id = $1 ORDER BY created_at ASC`,
      [req.params.id]
    );
    res.json(result.rows);
  } catch (err) {
    console.error("[PHOTOS LIST]", err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

/* Upload (plusieurs fichiers) */
router.post("/:id/photos", authMiddleware, requireWriteAccess, (req, res, next) => {
  /* Une erreur d'envoi (photo trop lourde, autre chose qu'une image) rendait
     une page d'erreur du serveur : on dit ce qui ne va pas. */
  photoUpload.array("photos", PHOTO_MAX_PER_ACTIVITY)(req, res, (err) => {
    if (!err) return next();
    const message = err.code === "LIMIT_FILE_SIZE"
      ? "Photo trop lourde : 3 Mo au plus."
      : err.code === "LIMIT_FILE_COUNT" || err.code === "LIMIT_UNEXPECTED_FILE"
        ? `${PHOTO_MAX_PER_ACTIVITY} photos au plus par activité.`
        : err.message || "Photo refusée.";
    return res.status(400).json({ error: message });
  });
}, async (req, res) => {
  try {
    if (!req.files || req.files.length === 0)
      return res.status(400).json({ error: "Aucun fichier" });

    /* Seulement sur une activité qu'on peut modifier. */
    const { rows: [activite] } = await pool.query(
      "SELECT id, partner_id, coach_id FROM activities WHERE id = $1",
      [req.params.id]
    );
    if (!activite) return res.status(404).json({ error: "Activité introuvable" });
    if (!isOwner(req, activite)) return res.status(403).json({ error: "Accès refusé" });

    const countRes = await pool.query(
      "SELECT COUNT(*)::int AS total FROM activity_photos WHERE activity_id = $1",
      [req.params.id]
    );
    const current = countRes.rows[0].total;
    const slots = PHOTO_MAX_PER_ACTIVITY - current;

    if (slots <= 0)
      return res.status(400).json({ error: `Limite atteinte : ${PHOTO_MAX_PER_ACTIVITY} photos max par activité.` });

    const filesToInsert = req.files.slice(0, slots);

    const inserted = [];
    for (const file of filesToInsert) {
      const r = await pool.query(
        `INSERT INTO activity_photos (activity_id, filename, mime_type, data, uploaded_by)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, filename, mime_type, uploaded_by, created_at`,
        [req.params.id, file.originalname, file.mimetype, file.buffer, req.user.id]
      );
      inserted.push(r.rows[0]);
    }
    res.json({ inserted, skipped: req.files.length - filesToInsert.length });
  } catch (err) {
    console.error("[PHOTOS UPLOAD]", err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

/* Servir une photo (image binaire) */
router.get("/:id/photos/:photoId", authMiddleware, async (req, res) => {
  try {
    const r = await pool.query(
      `SELECT filename, mime_type, data FROM activity_photos WHERE id = $1 AND activity_id = $2`,
      [req.params.photoId, req.params.id]
    );
    if (!r.rows.length) return res.status(404).json({ error: "Photo introuvable" });

    const { filename, mime_type, data } = r.rows[0];
    const buffer = Buffer.isBuffer(data) ? data : Buffer.from(data);
    res.setHeader("Content-Type", mime_type || "image/jpeg");
    res.setHeader("Content-Length", buffer.length);
    res.setHeader("Cache-Control", "public, max-age=86400");
    res.end(buffer);
  } catch (err) {
    console.error("[PHOTO SERVE]", err);
    if (!res.headersSent) res.status(500).json({ error: "Erreur serveur" });
  }
});

/* Supprimer une photo (uploader ou admin) */
router.delete("/:id/photos/:photoId", authMiddleware, requireWriteAccess, async (req, res) => {
  try {
    const r = await pool.query(
      `SELECT uploaded_by FROM activity_photos WHERE id = $1 AND activity_id = $2`,
      [req.params.photoId, req.params.id]
    );
    if (!r.rows.length) return res.status(404).json({ error: "Photo introuvable" });

    const { rows: [activite] } = await pool.query(
      "SELECT id, partner_id, coach_id FROM activities WHERE id = $1",
      [req.params.id]
    );
    if (!activite || !isOwner(req, activite)) return res.status(403).json({ error: "Accès refusé" });
    if (req.user.role !== "admin" && r.rows[0].uploaded_by !== req.user.id)
      return res.status(403).json({ error: "Accès refusé" });

    await pool.query(`DELETE FROM activity_photos WHERE id = $1`, [req.params.photoId]);
    res.json({ success: true });
  } catch (err) {
    console.error("[PHOTO DELETE]", err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

/* ===== FEUILLES DE PRÉSENCE SIGNÉES =====
 *
 * La feuille papier, scannée en PDF ou photographiée, jointe à l'activité
 * (migrations/feuillesPresence.js). Le type du fichier est lu dans ses
 * premiers octets, pas dans ce que déclare le navigateur : on ne renvoie que
 * des PDF et des images, jamais une page qu'un navigateur exécuterait. */
const FEUILLES_MAX_PAR_ACTIVITE = 10;
const FEUILLE_TAILLE_MAX = 10 * 1024 * 1024;

const feuilleUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: FEUILLE_TAILLE_MAX, files: FEUILLES_MAX_PAR_ACTIVITE },
});

function typeDeFeuille(buffer) {
  if (!buffer || buffer.length < 12) return null;
  const debut = buffer.subarray(0, 12);
  if (debut.subarray(0, 5).toString("latin1") === "%PDF-") return "application/pdf";
  if (debut[0] === 0xff && debut[1] === 0xd8 && debut[2] === 0xff) return "image/jpeg";
  if (debut.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (debut.subarray(0, 4).toString("latin1") === "RIFF" && debut.subarray(8, 12).toString("latin1") === "WEBP") return "image/webp";
  /* Photos d'iPhone : HEIC / HEIF. */
  if (debut.subarray(4, 8).toString("latin1") === "ftyp" && /^(heic|heix|hevc|mif1|msf1|heif)$/.test(debut.subarray(8, 12).toString("latin1"))) return "image/heic";
  return null;
}

async function activitePourFeuilles(id) {
  await feuillesPretes();
  const { rows } = await pool.query("SELECT id, title, partner_id, coach_id FROM activities WHERE id = $1", [id]);
  return rows[0] || null;
}

router.get("/:id/feuilles", authMiddleware, async (req, res) => {
  try {
    const activite = await activitePourFeuilles(req.params.id);
    if (!activite) return res.status(404).json({ error: "Activité introuvable" });
    if (!(await peutConsulter(req, activite))) return res.status(403).json({ error: "Accès refusé" });
    const { rows } = await pool.query(
      `SELECT id, nom_fichier, mime_type, taille, depose_par, depose_par_nom, depose_le
         FROM activite_feuilles_presence WHERE activity_id = $1 ORDER BY depose_le ASC, id ASC`,
      [activite.id]
    );
    res.json({ feuilles: rows, max: FEUILLES_MAX_PAR_ACTIVITE, taille_max: FEUILLE_TAILLE_MAX });
  } catch (err) {
    console.error("[FEUILLES LIST]", err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

router.post("/:id/feuilles", authMiddleware, requireWriteAccess, (req, res, next) => {
  feuilleUpload.array("feuilles", FEUILLES_MAX_PAR_ACTIVITE)(req, res, (err) => {
    if (!err) return next();
    const message = err.code === "LIMIT_FILE_SIZE"
      ? "Fichier trop lourd : 10 Mo au plus par feuille."
      : err.code === "LIMIT_FILE_COUNT"
        ? `${FEUILLES_MAX_PAR_ACTIVITE} feuilles au plus par envoi.`
        : "Fichier refusé.";
    return res.status(400).json({ error: message });
  });
}, async (req, res) => {
  try {
    const activite = await activitePourFeuilles(req.params.id);
    if (!activite) return res.status(404).json({ error: "Activité introuvable" });
    if (!isOwner(req, activite)) return res.status(403).json({ error: "Accès refusé" });
    const fichiers = req.files || [];
    if (!fichiers.length) return res.status(400).json({ error: "Aucun fichier reçu." });

    const refuses = fichiers.filter((f) => !typeDeFeuille(f.buffer)).map((f) => f.originalname);
    if (refuses.length) {
      return res.status(400).json({
        error: `Seuls les PDF et les images (JPEG, PNG, WebP, HEIC) sont acceptés : ${refuses.join(", ")}.`,
      });
    }

    const { rows: [{ n }] } = await pool.query(
      "SELECT COUNT(*)::int AS n FROM activite_feuilles_presence WHERE activity_id = $1",
      [activite.id]
    );
    if (n + fichiers.length > FEUILLES_MAX_PAR_ACTIVITE) {
      return res.status(400).json({
        error: `${FEUILLES_MAX_PAR_ACTIVITE} feuilles au plus par activité : il en reste ${Math.max(0, FEUILLES_MAX_PAR_ACTIVITE - n)} à ajouter.`,
      });
    }

    const nom = req.user.full_name || req.user.email || null;
    const ajoutees = [];
    for (const f of fichiers) {
      const { rows: [ligne] } = await pool.query(
        `INSERT INTO activite_feuilles_presence
           (activity_id, nom_fichier, mime_type, taille, data, depose_par, depose_par_nom)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING id, nom_fichier, mime_type, taille, depose_par, depose_par_nom, depose_le`,
        [activite.id, String(f.originalname || "feuille").slice(0, 200), typeDeFeuille(f.buffer),
          f.size, f.buffer, req.user.id, nom]
      );
      ajoutees.push(ligne);
    }
    logAudit(req, "CREATE", "activite_feuilles_presence", activite.id, activite.title, {
      feuilles: ajoutees.map((f) => f.nom_fichier),
    });
    res.json({ ajoutees });
  } catch (err) {
    console.error("[FEUILLES UPLOAD]", err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

router.get("/:id/feuilles/:feuilleId", authMiddleware, async (req, res) => {
  try {
    const activite = await activitePourFeuilles(req.params.id);
    if (!activite) return res.status(404).json({ error: "Activité introuvable" });
    if (!(await peutConsulter(req, activite))) return res.status(403).json({ error: "Accès refusé" });
    const { rows } = await pool.query(
      "SELECT nom_fichier, mime_type, data FROM activite_feuilles_presence WHERE id = $1 AND activity_id = $2",
      [req.params.feuilleId, activite.id]
    );
    if (!rows.length) return res.status(404).json({ error: "Feuille introuvable" });
    const { nom_fichier, mime_type, data } = rows[0];
    const buffer = Buffer.isBuffer(data) ? data : Buffer.from(data);
    const type = typeDeFeuille(buffer) || "application/octet-stream";
    res.setHeader("Content-Type", type === mime_type ? type : "application/octet-stream");
    res.setHeader("Content-Length", buffer.length);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "private, max-age=300");
    res.setHeader(
      "Content-Disposition",
      `${req.query.telecharger ? "attachment" : "inline"}; filename*=UTF-8''${encodeURIComponent(nom_fichier)}`
    );
    res.end(buffer);
  } catch (err) {
    console.error("[FEUILLE SERVE]", err);
    if (!res.headersSent) res.status(500).json({ error: "Erreur serveur" });
  }
});

/* Retirer une feuille : celui qui l'a déposée, ou un administrateur. */
router.delete("/:id/feuilles/:feuilleId", authMiddleware, requireWriteAccess, async (req, res) => {
  try {
    const activite = await activitePourFeuilles(req.params.id);
    if (!activite) return res.status(404).json({ error: "Activité introuvable" });
    if (!isOwner(req, activite)) return res.status(403).json({ error: "Accès refusé" });
    const { rows } = await pool.query(
      "SELECT nom_fichier, depose_par FROM activite_feuilles_presence WHERE id = $1 AND activity_id = $2",
      [req.params.feuilleId, activite.id]
    );
    if (!rows.length) return res.status(404).json({ error: "Feuille introuvable" });
    if (req.user.role !== "admin" && rows[0].depose_par !== req.user.id) {
      return res.status(403).json({ error: "Seul celui qui l'a déposée, ou un administrateur, peut la retirer." });
    }
    await pool.query("DELETE FROM activite_feuilles_presence WHERE id = $1", [req.params.feuilleId]);
    logAudit(req, "DELETE", "activite_feuilles_presence", activite.id, activite.title, { feuille: rows[0].nom_fichier });
    res.json({ success: true });
  } catch (err) {
    console.error("[FEUILLE DELETE]", err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

/* ===== LISTE IMPORTEE TELLE QUELLE : LE DOUTE, ET SA LEVEE =====
 *
 * Une liste entree telle quelle porte des rapprochements que l'import a vus
 * et n'a pas faits. Tant que personne ne les a regardes, l'effectif de
 * l'activite est sous reserve — il peut compter deux fois la meme personne,
 * ou pas.
 *
 * Un administrateur tranche, cas par cas : « c'est la meme personne » reunit
 * les deux fiches sans rien supprimer, « ce sont deux personnes » enregistre
 * la decision pour qu'elle ne revienne pas. Quand plus rien n'attend, la
 * liste peut etre validee et le badge tombe.
 *
 * On ne force pas le passage par la revue : un responsable peut valider une
 * liste dont il est sur sans trancher chaque cas. Ce qui compte, c'est que
 * quelqu'un ait regarde et signe.
 */
/* ===== DOUBLONS D'UNE LISTE DÉJÀ IMPORTÉE =====
 *
 * La détection de l'import (services/doublonsListe.js) appliquée à une liste
 * déjà en place : les listes importées avant elle ont pu laisser passer « Awa
 * NIANG » et « NIANG Awa », ou deux lignes au même nom dont une seule avait un
 * numéro. L'administrateur voit les groupes, avec leur raison, et décide.
 *
 * Corriger, c'est faire ce que l'import aurait fait : une seule inscription
 * pour la personne. La fiche la mieux renseignée reste inscrite et reçoit ce
 * que les autres avaient en plus (numéro, adresse…) sans rien écraser ; les
 * autres lignes quittent la liste de cette activité. Chaque retrait est
 * consigné et se remet en place depuis Participants → Inscriptions retirées.
 * Les fiches elles-mêmes ne sont pas supprimées, et rien ne touche aux autres
 * activités.
 */
const CHAMPS_FICHE_DOUBLON = ["email", "telephone", "genre", "age_range", "statut", "structure", "nom", "prenom"];

async function fichesDeLaListe(client, activiteId) {
  const { rows } = await client.query(
    `SELECT p.id, p.nom, p.prenom, p.email, p.telephone, p.genre, p.age_range, p.statut, p.structure,
            (SELECT COUNT(*) FROM activity_participants x WHERE x.participant_id = p.id)::int AS total_activites
       FROM activity_participants ap
       JOIN participants p ON p.id = ap.participant_id
      WHERE ap.activity_id = $1
      ORDER BY p.id`,
    [activiteId]
  );
  return rows;
}

function analyserListe(fiches) {
  const analyse = analyserDoublons(fiches);
  const groupes = analyse.groupes.map((g) => ({
    id: g.id,
    niveau: g.niveau,
    defaut: g.defaut,
    raisons: g.raisons,
    /* Les lignes sont désignées par leur fiche : c'est par elle qu'on
       corrigera. */
    lignes: g.lignes.map((k) => fiches[k].id),
    cotes: g.cotes ? g.cotes.map((c) => c.map((k) => fiches[k].id)) : null,
    detail: g.lignes.map((k) => ({
      ligne: fiches[k].id,
      etiquette: `fiche ${fiches[k].id}`,
      nom: fiches[k].nom || null,
      prenom: fiches[k].prenom || null,
      email: fiches[k].email || null,
      telephone: fiches[k].telephone || null,
      genre: fiches[k].genre || null,
      tranche_age: fiches[k].age_range || null,
      autres_activites: Math.max(0, (fiches[k].total_activites || 1) - 1),
    })),
  }));
  return { groupes, resume: analyse.resume };
}

router.get("/:id/doublons", authMiddleware, requireAdmin, async (req, res) => {
  try {
    const activiteId = Number(req.params.id);
    if (!Number.isInteger(activiteId)) return res.status(400).json({ error: "Activité invalide" });
    const fiches = await fichesDeLaListe(pool, activiteId);
    res.json({ inscriptions: fiches.length, ...analyserListe(fiches) });
  } catch (err) {
    console.error("[DOUBLONS LISTE]", err);
    res.status(500).json({ error: "La vérification des doublons a échoué." });
  }
});

router.post("/:id/doublons/corriger", authMiddleware, requireAdmin, async (req, res) => {
  const client = await pool.connect();
  let ouverte = false;
  try {
    const activiteId = Number(req.params.id);
    if (!Number.isInteger(activiteId)) return res.status(400).json({ error: "Activité invalide" });
    const demandes = (Array.isArray(req.body?.fusions) ? req.body.fusions : [])
      .filter(Array.isArray)
      .map((e) => [...new Set(e.map(Number).filter(Number.isInteger))])
      .filter((e) => e.length >= 2);
    if (!demandes.length) return res.status(400).json({ error: "Aucun groupe à corriger." });

    const { rows: [activite] } = await pool.query("SELECT id, title FROM activities WHERE id = $1", [activiteId]);
    if (!activite) return res.status(404).json({ error: "Activité introuvable" });

    await client.query("BEGIN");
    ouverte = true;

    /* On ne retire que ce que la détection rapproche, sur la liste telle
       qu'elle est maintenant : l'écran ne peut pas désigner n'importe quelles
       lignes, ni agir sur un état périmé. Chaque ensemble demandé doit tenir
       dans un même groupe détecté. */
    const fiches = await fichesDeLaListe(client, activiteId);
    const parId = new Map(fiches.map((f) => [f.id, f]));
    const { groupes } = analyserListe(fiches);
    const ensembleDe = (id) => groupes.filter((g) => g.lignes.includes(id));

    const renseignes = (f) => CHAMPS_FICHE_DOUBLON.filter((c) => f[c] && String(f[c]).trim()).length;
    const retirees = [];
    const completees = [];
    let refusees = 0;
    const dejaRetirees = new Set();

    for (const demande of demandes) {
      const presentes = demande.filter((id) => parId.has(id) && !dejaRetirees.has(id));
      if (presentes.length < 2) { refusees += 1; continue; }
      const communs = ensembleDe(presentes[0]).filter((g) => presentes.every((id) => g.lignes.includes(id)));
      if (!communs.length) { refusees += 1; continue; }

      const ordre = presentes.map((id) => parId.get(id)).sort((a, b) =>
        renseignes(b) - renseignes(a) || (b.total_activites || 0) - (a.total_activites || 0) || a.id - b.id);
      const garder = ordre[0];
      const autres = ordre.slice(1);

      /* Ce que les autres lignes avaient en plus : sur la fiche gardée,
         seulement là où elle est vide. */
      const maj = {};
      for (const f of autres) {
        for (const c of CHAMPS_FICHE_DOUBLON) {
          const vide = !garder[c] || !String(garder[c]).trim();
          if (vide && !maj[c] && f[c] && String(f[c]).trim()) maj[c] = f[c];
        }
      }
      const colonnes = Object.keys(maj);
      if (colonnes.length) {
        await client.query(
          `UPDATE participants SET ${colonnes.map((c, i) => `${c} = COALESCE(NULLIF(${c}, ''), $${i + 2})`).join(", ")} WHERE id = $1`,
          [garder.id, ...colonnes.map((c) => maj[c])]
        );
        completees.push({ fiche: garder, maj });
      }

      for (const f of autres) {
        const { rowCount } = await client.query(
          "DELETE FROM activity_participants WHERE activity_id = $1 AND participant_id = $2",
          [activiteId, f.id]
        );
        if (!rowCount) continue;
        dejaRetirees.add(f.id);
        retirees.push({ fiche: f, garder, groupe: communs[0] });
      }
    }

    await client.query("COMMIT");
    ouverte = false;

    /* Une trace par ligne retirée : c'est elle qui permet de la remettre
       (Participants → Inscriptions retirées). */
    for (const { fiche, garder, groupe } of retirees) {
      await logAudit(
        req, "DELETE", "activity_participants", `${activiteId}:${fiche.id}`,
        `${fiche.prenom || ""} ${fiche.nom || ""}`.trim() || `fiche ${fiche.id}`,
        {
          motif: `doublon dans la liste : même personne que ${`${garder.prenom || ""} ${garder.nom || ""}`.trim() || `la fiche ${garder.id}`}`,
          suppression: true,
          doublon_de: garder.id,
          niveau: groupe.niveau,
          raisons: groupe.raisons,
          activite_id: activiteId,
          activite: activite.title,
          participant_id: fiche.id,
          fiche: {
            nom: fiche.nom || "", prenom: fiche.prenom || "",
            email: fiche.email || null, telephone: fiche.telephone || null,
          },
        }
      );
    }
    for (const { fiche, maj } of completees) {
      await logAudit(
        req, "UPDATE", "participants", fiche.id,
        `${fiche.prenom || ""} ${fiche.nom || ""}`.trim() || `fiche ${fiche.id}`,
        { motif: "complétée par une ligne en double de la même liste", activite_id: activiteId, champs: maj }
      );
    }
    if (retirees.length) {
      await computeAndStoreReliability(activiteId).catch((e) =>
        console.warn("[DOUBLONS LISTE] fiabilité:", e.message)
      );
    }

    res.json({
      retirees: retirees.length,
      fiches_completees: completees.length,
      refusees,
    });
  } catch (err) {
    if (ouverte) await client.query("ROLLBACK").catch(() => {});
    console.error("[DOUBLONS LISTE CORRIGER]", err);
    res.status(500).json({ error: "La correction a échoué." });
  } finally {
    client.release();
  }
});

router.get("/:id/liste/rapprochements", authMiddleware, requireAdmin, async (req, res) => {
  try {
    const { rows: act } = await pool.query(
      `SELECT id, title, liste_telle_quelle, liste_validee_le, liste_validee_par_nom
         FROM activities WHERE id = $1`,
      [req.params.id]
    );
    if (!act.length) return res.status(404).json({ error: "Activité introuvable" });

    /* Les fiches sont relues au passage : le nom consigne a l'import dit ce
       que le fichier portait, l'etat d'aujourd'hui dit si quelqu'un les a
       deja reunies entre-temps par un autre ecran. */
    const { rows } = await pool.query(
      `SELECT r.id, r.fiche_id, r.avec_fiche_id, r.motif, r.nom, r.prenom,
              r.email, r.telephone, r.avec, r.tranche, r.ecarte_le,
              pa.personne_id AS personne, pb.personne_id AS personne_avec
         FROM rapprochements_ecartes r
         LEFT JOIN participants pa ON pa.id = r.fiche_id
         LEFT JOIN participants pb ON pb.id = r.avec_fiche_id
        WHERE r.activity_id = $1
        ORDER BY r.tranche NULLS FIRST, r.id`,
      [req.params.id]
    );

    res.json({
      activite: act[0].title,
      telle_quelle: act[0].liste_telle_quelle === true,
      validee_le: act[0].liste_validee_le,
      validee_par: act[0].liste_validee_par_nom,
      en_attente: rows.filter((r) => !r.tranche).length,
      rapprochements: rows.map((r) => ({
        ...r,
        /* Deja reunies ailleurs : le dire evite de proposer un geste sans
           effet, et evite surtout de faire croire qu'il reste du travail. */
        deja_reunies: r.personne != null && r.personne === r.personne_avec,
      })),
    });
  } catch (err) {
    if (err?.code === "42P01" || err?.code === "42703") {
      await ensureListeTelleQuelle().catch(() => {});
      return res.json({ telle_quelle: false, en_attente: 0, rapprochements: [] });
    }
    console.error("[LISTE RAPPROCHEMENTS]", err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

router.post("/:id/liste/rapprochements/:rapprochementId", authMiddleware, requireAdmin, async (req, res) => {
  const client = await pool.connect();
  let ouverte = false;
  try {
    const decision = req.body?.decision;
    if (!["reuni", "distinct"].includes(decision)) {
      return res.status(400).json({ error: "Décision inconnue." });
    }

    const { rows } = await client.query(
      `SELECT id, fiche_id, avec_fiche_id FROM rapprochements_ecartes
        WHERE id = $1 AND activity_id = $2`,
      [req.params.rapprochementId, req.params.id]
    );
    if (!rows.length) return res.status(404).json({ error: "Rapprochement introuvable" });
    const r = rows[0];

    await client.query("BEGIN");
    ouverte = true;

    let deplacees = [];
    if (decision === "reuni" && r.fiche_id && r.avec_fiche_id) {
      /* Reunir, pas supprimer : les deux lignes de presence restent telles
         qu'elles ont ete ecrites, et c'est le nombre de personnes distinctes
         qui baisse. On peut revenir en arriere exactement. */
      const fait = await reunir(client, [r.fiche_id, r.avec_fiche_id]);
      deplacees = fait.deplacees;
    }

    await client.query(
      "UPDATE rapprochements_ecartes SET tranche = $1 WHERE id = $2",
      [decision, r.id]
    );

    await client.query("COMMIT");
    ouverte = false;

    logAudit(req, "UPDATE", "rapprochements_ecartes", r.id, null, {
      motif: decision === "reuni" ? "fiches réunies après revue" : "deux personnes distinctes",
      activite_id: Number(req.params.id),
      fiches: [r.fiche_id, r.avec_fiche_id],
      deplacees,
    });

    res.json({ decision, reunies: deplacees.length });
  } catch (err) {
    if (ouverte) await client.query("ROLLBACK").catch(() => {});
    console.error("[LISTE RAPPROCHEMENT DECISION]", err);
    res.status(500).json({ error: "Erreur serveur" });
  } finally {
    client.release();
  }
});

router.post("/:id/liste/valider", authMiddleware, requireAdmin, async (req, res) => {
  try {
    /* Le nom de celui qui signe : req.user ne porte que l'identifiant, et une
       validation anonyme ne vaut pas grand-chose six mois plus tard. */
    const { rows: qui } = await pool.query(
      "SELECT full_name FROM users WHERE id = $1", [req.user.id]
    );
    const { rows } = await pool.query(
      `UPDATE activities
          SET liste_validee_le = NOW(), liste_validee_par = $1, liste_validee_par_nom = $2
        WHERE id = $3
        RETURNING id, title, liste_validee_le, liste_validee_par_nom`,
      [req.user.id, qui[0]?.full_name || null, req.params.id]
    );
    if (!rows.length) return res.status(404).json({ error: "Activité introuvable" });

    const { rows: reste } = await pool.query(
      "SELECT COUNT(*)::int AS n FROM rapprochements_ecartes WHERE activity_id = $1 AND tranche IS NULL",
      [req.params.id]
    );

    logAudit(req, "UPDATE", "activities", req.params.id, rows[0].title, {
      action: "validation_liste_telle_quelle",
      /* Valider en laissant des cas ouverts est permis — mais ca se lit dans
         le journal, sinon la signature ne dirait pas ce qu'elle couvre. */
      rapprochements_non_tranches: reste[0].n,
    });

    res.json({
      validee_le: rows[0].liste_validee_le,
      validee_par: rows[0].liste_validee_par_nom,
      non_tranches: reste[0].n,
    });
  } catch (err) {
    console.error("[LISTE VALIDER]", err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

module.exports = router;
