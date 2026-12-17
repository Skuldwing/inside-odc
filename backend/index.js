require("dotenv").config();
const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const pool = require("./db");

/* ===== ROUTES ===== */
const authRoutes = require("./routes/auth.routes");
const activitiesRoutes = require("./routes/activities.routes");
const partnersRoutes = require("./routes/partners.routes");
const devicesRoutes = require("./routes/devices.routes");
const usersRoutes = require("./routes/users.routes");
const participantsRoutes = require("./routes/participants.routes");
const campagnesRoutes = require("./routes/campagnes.routes");
const importRoutes = require("./routes/import.routes");
const dashboardRoutes = require("./routes/dashboard.routes");
const budgetRoutes = require("./routes/budget.routes");
const audienceRoutes = require("./routes/audience.routes");
const socialKpisRoutes = require("./routes/socialKpis.routes");
const socialDashboardRoutes = require("./routes/socialDashboard.routes");
const socialReportRoutes = require("./routes/socialReport.routes");
const formsRoutes = require("./routes/forms.routes");
const checkinRoutes = require("./routes/checkin.routes");
const controleRoutes = require("./routes/controle.routes");
const verificationRoutes = require("./routes/verification.routes");
const voteRoutes = require("./routes/vote.routes");
const { router: emailTemplatesRoutes } = require("./routes/emailTemplates.routes");
const auditRoutes = require("./routes/audit.routes");
const reliabilityRoutes = require("./routes/reliability.routes");
const mbootayRoutes = require("./routes/mbootay.routes");
const xaletteRoutes = require("./routes/xalette.routes");
const goto27Routes = require("./routes/goto27.routes");
const profileRoutes = require("./routes/profile.routes");
const searchRoutes = require("./routes/search.routes");
const emailRoutes = require("./routes/email.routes");
const { ensureProfileSchema } = require("./migrations/profileSchema");
const { ensureCoachDevicesSchema } = require("./migrations/coachDevices");
const { ensureCampagnesSchema } = require("./migrations/campagnesSchema");
const { ensureContactsPartages } = require("./migrations/contactsPartages");
const { ensureAttestationsEnvoyees } = require("./migrations/attestationsEnvoyees");
const { ensureAttestationsTerminees } = require("./migrations/attestationsTerminees");
const { ensureModelesAttestation } = require("./migrations/modelesAttestation");
const { ensureEmargementPartenaire } = require("./migrations/emargementPartenaire");
const { ensureIdentitePersonnes } = require("./migrations/identitePersonnes");
const { ensureIdentitesDistinctes } = require("./migrations/identitesDistinctes");
const { ensureListeTelleQuelle } = require("./migrations/listeTelleQuelle");
const { ensureReservePartenaire } = require("./migrations/reservePartenaire");
const { ensureBudget } = require("./migrations/budget");
const { ensureAudience, entretenirAudience } = require("./migrations/audience");
const { ensureActivityDetailAndProfileSchema } = require("./migrations/activityDetailAndProfile");
const { ensureActivityTasksSchema } = require("./migrations/activityTasks");
const { ensureActivityAttentionSchema } = require("./migrations/activityAttention");
const { ensureActivityScheduleSchema } = require("./migrations/activitySchedule");
const { ensureGenreSource } = require("./migrations/genreSource");
const { ensureGoto27Acces } = require("./migrations/goto27Acces");
const { validationPrete } = require("./migrations/validationActivites");
const { journalPret } = require("./migrations/journalActivite");
const { feuillesPretes } = require("./migrations/feuillesPresence");
const { contreVerificationPrete } = require("./migrations/contreVerification");
const { rattachementCoachPret } = require("./migrations/rattachementCoach");
const modelesAttestationRoutes = require("./routes/modelesAttestation.routes");
const attestationsParticipantRoutes = require("./routes/attestationsParticipant.routes");
const desabonnementRoutes = require("./routes/desabonnement.routes");
const { infoVersion } = require("./version");

const requiredEnv = ["DATABASE_URL", "JWT_SECRET"];
const missingEnv = requiredEnv.filter((name) => !process.env[name]);

if (missingEnv.length > 0) {
  console.error(
    `Missing required environment variable(s): ${missingEnv.join(", ")}`
  );
  process.exit(1);
}

const app = express();

/* ===== MIDDLEWARE GLOBAL ===== */
app.set("trust proxy", 1);
app.use(helmet({
  crossOriginResourcePolicy: { policy: "cross-origin" },
}));

const globalRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: Number(process.env.RATE_LIMIT_MAX || 300),
  standardHeaders: true,
  legacyHeaders: false,
});

const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: Number(process.env.AUTH_RATE_LIMIT_MAX || 40),
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Trop de tentatives. Reessayez plus tard." },
});

/* Rate limit dédié aux routes vote — polling fréquent multi-utilisateurs sur même WiFi */
const voteRateLimiter = rateLimit({
  windowMs: 60 * 1000,  // 1 minute
  max: 3000,            // 250 utilisateurs × 12 req/min = 3000 req/min
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Trop de requêtes. Réessayez dans une minute." },
});

/* Route le trafic : /vote → limiteur souple, reste → limiteur global strict.

   /audience/signal sort du limiteur global et porte le sien, defini dans son
   routeur. La mesure d'audience envoie un signal toutes les vingt-cinq
   secondes de presence : une visite de dix minutes en depense une vingtaine,
   et quinze visites suffiraient a epuiser les trois cents appels du limiteur
   global. Comme une bonne part du trafic mobile senegalais sort par un petit
   nombre d'adresses operateur, ce sont les visiteurs reels qui seraient coupes
   — et avec eux le reste de l'API, pour la meme adresse.

   L'exemption vise cette seule adresse, et non tout /audience : la synthese et
   l'export restent sous le limiteur global, comme n'importe quelle page. */
app.use((req, res, next) => {
  if (req.path.startsWith("/vote")) return voteRateLimiter(req, res, next);
  if (req.path === "/audience/signal") return next();
  /* La signature du droit à l'image se fait sur place, toute une salle
     derrière la même adresse Wi-Fi : son routeur porte son propre plafond,
     plus large. */
  if (req.path.startsWith("/droit-image/public")) return next();
  return globalRateLimiter(req, res, next);
});

app.use((req, res, next) => {
  const start = Date.now();
  res.on("finish", () => {
    const durationMs = Date.now() - start;
    console.log(
      JSON.stringify({
        level: "info",
        type: "http",
        method: req.method,
        path: req.originalUrl,
        status: res.statusCode,
        duration_ms: durationMs,
      })
    );
  });
  next();
});

const allowedOrigins = process.env.CORS_ORIGIN
  ? process.env.CORS_ORIGIN.split(",").map((o) => o.trim()).filter(Boolean)
  : [];

if (process.env.NODE_ENV === "production" && allowedOrigins.length === 0) {
  console.warn(
    "Warning: CORS_ORIGIN not set — toutes les origines sont autorisees temporairement."
  );
}

/* Le desabonnement se monte AVANT le filtre d'origines, et c'est deliberé.
   Ses pages sont servies par l'API elle-meme : le formulaire de reabonnement
   renvoie donc une origine qui n'est pas celle du site, et le filtre la
   refusait — le destinataire recevait « Origine non autorisee » en guise de
   confirmation. Gmail, lui, appelle l'adresse sans origine du tout. Rien ici
   ne lit de session : il n'y a aucun acces a proteger. */
app.use("/desabonnement", desabonnementRoutes);

app.use(
  cors({
    origin: (origin, cb) => {
      if (!origin) return cb(null, true);
      if (allowedOrigins.length === 0) return cb(null, true);
      if (allowedOrigins.includes(origin)) return cb(null, true);
      if (process.env.NODE_ENV !== "production" && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) {
        return cb(null, true);
      }
      return cb(new Error("CORS_NOT_ALLOWED"));
    },
    credentials: true,
  })
);

app.use(express.json({ limit: process.env.JSON_BODY_LIMIT || "1mb" }));

/* ===== HEALTH CHECK ===== */
app.get("/", (req, res) => {
  res.send("Inside ODC API OK");
});

app.get("/healthz", async (req, res) => {
  const version = infoVersion();
  try {
    await pool.query("SELECT 1");
    res.json({ status: "ok", db: "up", version });
  } catch (err) {
    console.error(err);
    res.status(500).json({ status: "error", db: "down", version });
  }
});

/* ===== API ROUTES ===== */
app.use("/auth", authRateLimiter, authRoutes);
app.use("/activities", activitiesRoutes);
app.use("/partners", partnersRoutes);
app.use("/devices", devicesRoutes);
app.use("/users", usersRoutes);
app.use("/participants", participantsRoutes);
app.use("/campagnes", campagnesRoutes);
app.use("/import", importRoutes);
app.use("/dashboard", dashboardRoutes);
/* Reserve aux Admin + : les controles sont dans le routeur, pas ici. */
app.use("/budget", budgetRoutes);
/* Mesure d'audience : le signal est public, la synthese est reservee aux
   Admin +. Les deux controles vivent dans le routeur. */
app.use("/audience", audienceRoutes);
app.use("/social-kpis", socialKpisRoutes);
app.use("/social-dashboard", socialDashboardRoutes);
app.use("/social-dashboard", socialReportRoutes);
app.use("/forms", formsRoutes);
/* Droit à l'image : la page publique (signature) et la gestion. */
app.use("/droit-image", require("./routes/droitImage.routes"));
app.use("/checkin", checkinRoutes);
app.use("/vote", voteRoutes);
app.use("/email-templates", emailTemplatesRoutes);
app.use("/audit-logs", auditRoutes);
app.use("/reliability", reliabilityRoutes);
/* Contre-vérification : le tirage et les résultats sont réservés aux
   administrateurs ; la page de réponse est publique, protégée par son jeton. */
app.use("/controle", controleRoutes);
app.use("/verification", verificationRoutes);
app.use("/mbootay", mbootayRoutes);
app.use("/xalette", xaletteRoutes);
app.use("/goto27", goto27Routes);
app.use("/profile", profileRoutes);
app.use("/search", searchRoutes);
app.use("/email", emailRoutes);
app.use("/modeles-attestation", modelesAttestationRoutes);
app.use("/attestations-participant", attestationsParticipantRoutes);

app.use((req, res) => {
  res.status(404).json({ error: "Route introuvable" });
});

/* ===== ERROR HANDLER ===== */
app.use((err, req, res, next) => {
  if (err && err.message === "CORS_NOT_ALLOWED") {
    return res.status(403).json({ error: "Origine non autorisee" });
  }

  console.error(err);
  res.status(500).json({ error: "Erreur serveur" });
});

/* ===== MIGRATIONS AU DEMARRAGE ===== */
pool.query(`ALTER TABLE activities ADD COLUMN IF NOT EXISTS participants_manual INTEGER`)
  .then(() => console.log("Migration OK: participants_manual"))
  .catch((err) => console.warn("Migration participants_manual:", err.message));

pool.query(`ALTER TABLE activities ADD COLUMN IF NOT EXISTS date_fin DATE`)
  .then(() => console.log("Migration OK: date_fin"))
  .catch((err) => console.warn("Migration date_fin:", err.message));

pool.query(`
  CREATE TABLE IF NOT EXISTS vote_sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(255) NOT NULL,
    event_date DATE,
    status VARCHAR(20) DEFAULT 'draft',
    active_project_id UUID,
    created_by INTEGER REFERENCES users(id),
    created_at TIMESTAMP DEFAULT NOW()
  )
`).then(() => console.log("Migration OK: vote_sessions")).catch(e => console.warn("Migration vote_sessions:", e.message));

pool.query(`
  CREATE TABLE IF NOT EXISTS vote_projects (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id UUID REFERENCES vote_sessions(id) ON DELETE CASCADE,
    name VARCHAR(255) NOT NULL,
    porteur VARCHAR(255),
    description TEXT,
    order_num INTEGER DEFAULT 0,
    status VARCHAR(20) DEFAULT 'pending',
    created_at TIMESTAMP DEFAULT NOW()
  )
`).then(() => console.log("Migration OK: vote_projects")).catch(e => console.warn("Migration vote_projects:", e.message));

pool.query(`
  CREATE TABLE IF NOT EXISTS vote_criteria (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id UUID REFERENCES vote_sessions(id) ON DELETE CASCADE,
    name VARCHAR(255) NOT NULL,
    scale INTEGER DEFAULT 10,
    weight NUMERIC(4,2) DEFAULT 1,
    order_num INTEGER DEFAULT 0,
    created_at TIMESTAMP DEFAULT NOW()
  )
`).then(() => console.log("Migration OK: vote_criteria")).catch(e => console.warn("Migration vote_criteria:", e.message));

pool.query(`
  CREATE TABLE IF NOT EXISTS vote_jury (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id UUID REFERENCES vote_sessions(id) ON DELETE CASCADE,
    pseudo VARCHAR(100) NOT NULL,
    avatar VARCHAR(20) DEFAULT '🧑',
    token UUID UNIQUE DEFAULT gen_random_uuid(),
    joined_at TIMESTAMP DEFAULT NOW()
  )
`).then(() => console.log("Migration OK: vote_jury")).catch(e => console.warn("Migration vote_jury:", e.message));

/* Contrainte unicité pseudo par session (migration idempotente) */
pool.query(`
  DO $$
  BEGIN
    -- Supprimer les doublons en gardant la ligne la plus récente (joined_at DESC)
    DELETE FROM vote_jury
    WHERE id NOT IN (
      SELECT DISTINCT ON (session_id, pseudo) id
      FROM vote_jury
      ORDER BY session_id, pseudo, joined_at DESC NULLS LAST
    );
    IF NOT EXISTS (
      SELECT 1 FROM pg_constraint WHERE conname = 'vote_jury_session_pseudo_unique'
    ) THEN
      ALTER TABLE vote_jury ADD CONSTRAINT vote_jury_session_pseudo_unique UNIQUE (session_id, pseudo);
    END IF;
  END;
  $$
`).then(() => console.log("Migration OK: vote_jury_unique")).catch(e => console.warn("Migration vote_jury_unique:", e.message));

/* Colonne avatar en TEXT pour supporter les URLs DiceBear */
pool.query(`
  DO $$
  BEGIN
    ALTER TABLE vote_jury ALTER COLUMN avatar TYPE TEXT;
  EXCEPTION WHEN others THEN NULL;
  END;
  $$
`).then(() => console.log("Migration OK: vote_jury_avatar_text")).catch(e => console.warn("Migration vote_jury_avatar_text:", e.message));

/* Colonne email pour récupération de session */
pool.query(`
  DO $$
  BEGIN
    IF NOT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_name='vote_jury' AND column_name='email'
    ) THEN
      ALTER TABLE vote_jury ADD COLUMN email VARCHAR(255);
    END IF;
  END;
  $$
`).then(() => console.log("Migration OK: vote_jury_email")).catch(e => console.warn("Migration vote_jury_email:", e.message));

/* Index unique partiel : un email par session (NULL exclus) */
pool.query(`
  CREATE UNIQUE INDEX IF NOT EXISTS vote_jury_session_email_idx
  ON vote_jury (session_id, email)
  WHERE email IS NOT NULL
`).then(() => console.log("Migration OK: vote_jury_email_idx")).catch(e => console.warn("Migration vote_jury_email_idx:", e.message));

pool.query(`
  CREATE TABLE IF NOT EXISTS vote_scores (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id UUID REFERENCES vote_sessions(id) ON DELETE CASCADE,
    project_id UUID REFERENCES vote_projects(id) ON DELETE CASCADE,
    jury_id UUID REFERENCES vote_jury(id) ON DELETE CASCADE,
    criteria_id UUID REFERENCES vote_criteria(id) ON DELETE CASCADE,
    score NUMERIC(4,1) NOT NULL,
    comment TEXT,
    submitted_at TIMESTAMP DEFAULT NOW(),
    UNIQUE(project_id, jury_id, criteria_id)
  )
`).then(() => console.log("Migration OK: vote_scores")).catch(e => console.warn("Migration vote_scores:", e.message));

/* Colonnes timer (ajout safe sur tables existantes) */
pool.query(`ALTER TABLE vote_sessions ADD COLUMN IF NOT EXISTS pitch_duration_minutes INT DEFAULT 5`)
  .then(() => console.log("Migration OK: vote_sessions.pitch_duration_minutes")).catch(e => console.warn("Migration pitch_duration_minutes:", e.message));
pool.query(`ALTER TABLE vote_sessions ADD COLUMN IF NOT EXISTS qa_duration_minutes INT DEFAULT 5`)
  .then(() => console.log("Migration OK: vote_sessions.qa_duration_minutes")).catch(e => console.warn("Migration qa_duration_minutes:", e.message));
pool.query(`ALTER TABLE vote_projects ADD COLUMN IF NOT EXISTS started_at TIMESTAMPTZ`)
  .then(() => console.log("Migration OK: vote_projects.started_at")).catch(e => console.warn("Migration started_at:", e.message));
pool.query(`ALTER TABLE vote_projects ADD COLUMN IF NOT EXISTS qa_started_at TIMESTAMPTZ`)
  .then(() => console.log("Migration OK: vote_projects.qa_started_at")).catch(e => console.warn("Migration qa_started_at:", e.message));
pool.query(`ALTER TABLE vote_projects ADD COLUMN IF NOT EXISTS pitch_stopped_at TIMESTAMPTZ`)
  .then(() => console.log("Migration OK: vote_projects.pitch_stopped_at")).catch(e => console.warn("Migration pitch_stopped_at:", e.message));
pool.query(`ALTER TABLE vote_projects ADD COLUMN IF NOT EXISTS qa_stopped_at TIMESTAMPTZ`)
  .then(() => console.log("Migration OK: vote_projects.qa_stopped_at")).catch(e => console.warn("Migration qa_stopped_at:", e.message));
pool.query(`ALTER TABLE vote_criteria ADD COLUMN IF NOT EXISTS description TEXT`)
  .then(() => console.log("Migration OK: vote_criteria.description")).catch(e => console.warn("Migration criteria.description:", e.message));

pool.query(`
  CREATE TABLE IF NOT EXISTS partner_devices (
    partner_id INTEGER NOT NULL REFERENCES partners(id) ON DELETE CASCADE,
    device_id  INTEGER NOT NULL REFERENCES devices(id)  ON DELETE CASCADE,
    PRIMARY KEY (partner_id, device_id)
  )
`).then(() => console.log("Migration OK: partner_devices")).catch(e => console.warn("Migration partner_devices:", e.message));

pool.query(`
  CREATE TABLE IF NOT EXISTS email_templates (
    slug        TEXT PRIMARY KEY,
    label       TEXT NOT NULL,
    description TEXT,
    subject     TEXT NOT NULL,
    body_html   TEXT NOT NULL,
    variables   JSONB NOT NULL DEFAULT '[]',
    updated_at  TIMESTAMP DEFAULT NOW()
  )
`).then(() => console.log("Migration OK: email_templates")).catch(e => console.warn("Migration email_templates:", e.message));

/* Rôle coach */
pool.query(`
  DO $$
  BEGIN
    BEGIN
      ALTER TABLE users DROP CONSTRAINT users_role_check;
    EXCEPTION WHEN undefined_object THEN NULL;
    END;
    BEGIN
      ALTER TABLE users ADD CONSTRAINT users_role_check
        CHECK (role IN ('admin','partner','viewer','coach'));
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
  END$$;
`).then(() => console.log("Migration OK: users role=coach")).catch(e => console.warn("Migration users role:", e.message));

pool.query(`ALTER TABLE activities ADD COLUMN IF NOT EXISTS coach_id INTEGER REFERENCES users(id)`)
  .then(() => console.log("Migration OK: activities.coach_id")).catch(e => console.warn("Migration coach_id:", e.message));

pool.query(`ALTER TABLE activities ADD COLUMN IF NOT EXISTS report_filename TEXT`)
  .then(() => console.log("Migration OK: activities.report_filename")).catch(e => console.warn("Migration report_filename:", e.message));

pool.query(`ALTER TABLE activities ADD COLUMN IF NOT EXISTS report_data BYTEA`)
  .then(() => console.log("Migration OK: activities.report_data")).catch(e => console.warn("Migration report_data:", e.message));

pool.query(`ALTER TABLE activities ADD COLUMN IF NOT EXISTS mode TEXT DEFAULT 'presentiel'`)
  .then(() => console.log("Migration OK: activities.mode")).catch(e => console.warn("Migration mode:", e.message));

pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS objective_beneficiaries INTEGER DEFAULT NULL`)
  .then(() => console.log("Migration OK: users.objective_beneficiaries"))
  .catch(e => console.warn("Migration users.objective_beneficiaries:", e.message));

pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMPTZ`)
  .then(() => console.log("Migration OK: users.last_seen_at"))
  .catch(e => console.warn("Migration users.last_seen_at:", e.message));

pool.query(`
  CREATE TABLE IF NOT EXISTS audit_logs (
    id             BIGSERIAL PRIMARY KEY,
    user_id        INTEGER,
    user_full_name TEXT,
    user_role      TEXT,
    action         TEXT NOT NULL,
    resource       TEXT NOT NULL,
    resource_id    TEXT,
    resource_label TEXT,
    details        JSONB DEFAULT '{}',
    ip_address     TEXT,
    created_at     TIMESTAMPTZ DEFAULT NOW()
  )
`).then(() => console.log("Migration OK: audit_logs")).catch(e => console.warn("Migration audit_logs:", e.message));

/* Migration : colonnes campagnes emailing */
pool.query(`
  ALTER TABLE campagnes
  ADD COLUMN IF NOT EXISTS subject TEXT,
  ADD COLUMN IF NOT EXISTS html_body TEXT,
  ADD COLUMN IF NOT EXISTS recipients_type TEXT DEFAULT 'all_participants',
  ADD COLUMN IF NOT EXISTS activity_id INTEGER,
  ADD COLUMN IF NOT EXISTS custom_emails TEXT DEFAULT '[]',
  ADD COLUMN IF NOT EXISTS send_mode TEXT DEFAULT 'publipostage',
  ADD COLUMN IF NOT EXISTS sent_count INTEGER DEFAULT 0,
  ADD COLUMN IF NOT EXISTS failed_count INTEGER DEFAULT 0,
  ADD COLUMN IF NOT EXISTS sent_at TIMESTAMPTZ
`).then(() => console.log("Migration OK: campagnes emailing columns")).catch(e => console.warn("Migration campagnes columns:", e.message));

/* Migration : ajouter youtube dans la contrainte CHECK de social_media_kpis */
pool.query(`
  DO $$
  BEGIN
    BEGIN
      ALTER TABLE social_media_kpis DROP CONSTRAINT social_media_kpis_platform_check;
    EXCEPTION WHEN undefined_object THEN NULL;
    END;
    BEGIN
      ALTER TABLE social_media_kpis ADD CONSTRAINT social_media_kpis_platform_check
        CHECK (platform IN ('facebook','instagram','linkedin','x','tiktok','youtube'));
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
  END$$;
`).then(() => console.log("Migration OK: social_media_kpis youtube")).catch(e => console.warn("Migration social youtube:", e.message));

pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS notifications_last_seen_at TIMESTAMPTZ`)
  .then(() => console.log("Migration OK: users.notifications_last_seen_at"))
  .catch(e => console.warn("Migration notifications_last_seen_at:", e.message));

/* ── Vote : présentation projets + espace invités ── */
pool.query(`ALTER TABLE vote_projects ADD COLUMN IF NOT EXISTS presentation_url TEXT`)
  .then(() => console.log("Migration OK: vote_projects.presentation_url"))
  .catch(e => console.warn("Migration presentation_url:", e.message));

pool.query(`ALTER TABLE vote_projects ADD COLUMN IF NOT EXISTS presentation_pdf TEXT`)
  .then(() => console.log("Migration OK: vote_projects.presentation_pdf"))
  .catch(e => console.warn("Migration presentation_pdf:", e.message));

pool.query(`ALTER TABLE vote_projects ADD COLUMN IF NOT EXISTS video_url TEXT`)
  .then(() => console.log("Migration OK: vote_projects.video_url"))
  .catch(e => console.warn("Migration video_url:", e.message));

pool.query(`ALTER TABLE vote_projects ADD COLUMN IF NOT EXISTS video_file TEXT`)
  .then(() => console.log("Migration OK: vote_projects.video_file"))
  .catch(e => console.warn("Migration video_file:", e.message));

pool.query(`ALTER TABLE vote_sessions ADD COLUMN IF NOT EXISTS projector_video_active BOOLEAN DEFAULT FALSE`)
  .then(() => console.log("Migration OK: vote_sessions.projector_video_active"))
  .catch(e => console.warn("Migration projector_video_active:", e.message));

pool.query(`ALTER TABLE vote_sessions ADD COLUMN IF NOT EXISTS backdrop TEXT`)
  .then(() => console.log("Migration OK: vote_sessions.backdrop"))
  .catch(e => console.warn("Migration backdrop:", e.message));

pool.query(`
  CREATE TABLE IF NOT EXISTS vote_backdrop_files (
    filename    TEXT PRIMARY KEY,
    mimetype    TEXT NOT NULL,
    data        BYTEA NOT NULL,
    created_at  TIMESTAMPTZ DEFAULT NOW()
  )
`).then(() => console.log("Migration OK: vote_backdrop_files")).catch(e => console.warn("Migration vote_backdrop_files:", e.message));

pool.query(`
  CREATE TABLE IF NOT EXISTS vote_guests (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id UUID REFERENCES vote_sessions(id) ON DELETE CASCADE,
    prenom     VARCHAR(100) NOT NULL,
    nom        VARCHAR(100) NOT NULL,
    avatar     TEXT DEFAULT '🎓',
    email      VARCHAR(255),
    token      UUID UNIQUE DEFAULT gen_random_uuid(),
    joined_at  TIMESTAMPTZ DEFAULT NOW()
  )
`).then(() => console.log("Migration OK: vote_guests")).catch(e => console.warn("Migration vote_guests:", e.message));

pool.query(`
  CREATE TABLE IF NOT EXISTS vote_guest_predictions (
    id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    guest_id           UUID REFERENCES vote_guests(id) ON DELETE CASCADE,
    session_id         UUID REFERENCES vote_sessions(id) ON DELETE CASCADE,
    predicted_ranking  JSONB NOT NULL,
    submitted_at       TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE(guest_id, session_id)
  )
`).then(() => console.log("Migration OK: vote_guest_predictions")).catch(e => console.warn("Migration vote_guest_predictions:", e.message));

pool.query(`ALTER TABLE vote_projects ADD COLUMN IF NOT EXISTS is_female_led BOOLEAN DEFAULT FALSE`)
  .then(() => console.log("Migration OK: vote_projects.is_female_led")).catch(e => console.warn("Migration is_female_led:", e.message));

/* Cartons vert / rouge : desactives par defaut, une session existante ne doit
   pas changer de regle du jour au lendemain. Le seuil est exprime en pourcentage
   du maximum pondere — 50 % correspond a « la moyenne ». */
pool.query(`ALTER TABLE vote_sessions ADD COLUMN IF NOT EXISTS cartons_actifs BOOLEAN DEFAULT FALSE`)
  .then(() => console.log("Migration OK: vote_sessions.cartons_actifs")).catch(e => console.warn("Migration cartons_actifs:", e.message));
pool.query(`ALTER TABLE vote_sessions ADD COLUMN IF NOT EXISTS carton_seuil_pct INT DEFAULT 50`)
  .then(() => console.log("Migration OK: vote_sessions.carton_seuil_pct")).catch(e => console.warn("Migration carton_seuil_pct:", e.message));

pool.query(`ALTER TABLE vote_sessions ADD COLUMN IF NOT EXISTS coup_de_coeur_active BOOLEAN DEFAULT FALSE`)
  .then(() => console.log("Migration OK: vote_sessions.coup_de_coeur_active")).catch(e => console.warn("Migration coup_de_coeur_active:", e.message));

pool.query(`
  CREATE TABLE IF NOT EXISTS vote_coup_de_coeur_votes (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id  UUID REFERENCES vote_sessions(id) ON DELETE CASCADE,
    project_id  UUID REFERENCES vote_projects(id) ON DELETE CASCADE,
    voter_type  TEXT NOT NULL,
    voter_id    UUID NOT NULL,
    voted_at    TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE(session_id, voter_type, voter_id)
  )
`).then(() => console.log("Migration OK: vote_coup_de_coeur_votes")).catch(e => console.warn("Migration vote_coup_de_coeur_votes:", e.message));

/* ── Index pour les hot paths de polling (auth middleware exécuté à chaque requête) ── */
pool.query(`CREATE INDEX IF NOT EXISTS idx_vote_jury_token   ON vote_jury(token)`)
  .then(() => console.log("Migration OK: idx_vote_jury_token")).catch(e => console.warn("Migration idx_vote_jury_token:", e.message));
pool.query(`CREATE INDEX IF NOT EXISTS idx_vote_guests_token ON vote_guests(token)`)
  .then(() => console.log("Migration OK: idx_vote_guests_token")).catch(e => console.warn("Migration idx_vote_guests_token:", e.message));
pool.query(`CREATE INDEX IF NOT EXISTS idx_vote_projects_session ON vote_projects(session_id)`)
  .then(() => console.log("Migration OK: idx_vote_projects_session")).catch(e => console.warn("Migration idx_vote_projects_session:", e.message));
pool.query(`CREATE INDEX IF NOT EXISTS idx_vote_criteria_session ON vote_criteria(session_id)`)
  .then(() => console.log("Migration OK: idx_vote_criteria_session")).catch(e => console.warn("Migration idx_vote_criteria_session:", e.message));
pool.query(`CREATE INDEX IF NOT EXISTS idx_vote_scores_proj_jury ON vote_scores(project_id, jury_id)`)
  .then(() => console.log("Migration OK: idx_vote_scores_proj_jury")).catch(e => console.warn("Migration idx_vote_scores_proj_jury:", e.message));

/* Stockage persistant des fichiers de présentation (résiste aux redéploiements Railway) */
pool.query(`
  CREATE TABLE IF NOT EXISTS vote_presentation_files (
    filename    TEXT PRIMARY KEY,
    mimetype    TEXT NOT NULL,
    data        BYTEA NOT NULL,
    created_at  TIMESTAMPTZ DEFAULT NOW()
  )
`).then(() => console.log("Migration OK: vote_presentation_files")).catch(e => console.warn("Migration vote_presentation_files:", e.message));

/* Stockage persistant des vidéos (résiste aux redéploiements Railway) */
pool.query(`
  CREATE TABLE IF NOT EXISTS vote_video_files (
    filename    TEXT PRIMARY KEY,
    mimetype    TEXT NOT NULL,
    data        BYTEA NOT NULL,
    created_at  TIMESTAMPTZ DEFAULT NOW()
  )
`).then(() => console.log("Migration OK: vote_video_files")).catch(e => console.warn("Migration vote_video_files:", e.message));

/* Migration : photos d'activités */
pool.query(`
  CREATE TABLE IF NOT EXISTS activity_photos (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    activity_id  INTEGER REFERENCES activities(id) ON DELETE CASCADE,
    filename     TEXT NOT NULL,
    mime_type    TEXT NOT NULL DEFAULT 'image/jpeg',
    data         BYTEA NOT NULL,
    uploaded_by  INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at   TIMESTAMPTZ DEFAULT NOW()
  )
`).then(() => console.log("Migration OK: activity_photos")).catch(e => console.warn("Migration activity_photos:", e.message));

/* ── Fiabilité des données KPI partenaires ── */
(async () => {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS app_settings (
        key         TEXT PRIMARY KEY,
        value       JSONB NOT NULL,
        updated_at  TIMESTAMPTZ DEFAULT NOW()
      )
    `);
    await pool.query(`
      INSERT INTO app_settings (key, value)
      VALUES ('reliability_threshold', '{"threshold": 60}'::jsonb)
      ON CONFLICT (key) DO NOTHING
    `);
    await pool.query(`ALTER TABLE activities ADD COLUMN IF NOT EXISTS reliability_score NUMERIC(5,2)`);
    await pool.query(`ALTER TABLE activities ADD COLUMN IF NOT EXISTS reliability_status TEXT DEFAULT 'a_verifier' CHECK (reliability_status IN ('a_verifier','validee','rejetee'))`);
    await pool.query(`ALTER TABLE activities ADD COLUMN IF NOT EXISTS reliability_details JSONB DEFAULT '{}'::jsonb`);
    await pool.query(`ALTER TABLE activities ADD COLUMN IF NOT EXISTS reliability_manual_override BOOLEAN DEFAULT FALSE`);
    await pool.query(`ALTER TABLE activities ADD COLUMN IF NOT EXISTS duplicate_of INTEGER REFERENCES activities(id) ON DELETE SET NULL`);
    console.log("Migration OK: fiabilité (app_settings + colonnes activities)");

    /* Backfill : calcule le score des activités qui n'en ont pas encore */
    const { rows } = await pool.query(
      `SELECT id FROM activities WHERE reliability_score IS NULL ORDER BY id ASC`
    );
    if (rows.length === 0) return;

    const { computeAndStoreReliability } = require("./services/reliability");
    console.log(`Backfill fiabilité : ${rows.length} activité(s) à scorer...`);
    for (const row of rows) {
      await computeAndStoreReliability(row.id).catch((e) =>
        console.warn(`Backfill fiabilité activité ${row.id}:`, e.message)
      );
    }
    console.log("Backfill fiabilité terminé.");
  } catch (e) {
    console.warn("Migration fiabilité:", e.message);
  }
})();

/* ── CRM 360° partenaire ── */
pool.query(`ALTER TABLE partners ADD COLUMN IF NOT EXISTS pipeline_stage TEXT DEFAULT 'actif' CHECK (pipeline_stage IN ('prospect','actif','a_relancer','dormant'))`)
  .then(() => console.log("Migration OK: partners.pipeline_stage")).catch(e => console.warn("Migration pipeline_stage:", e.message));

pool.query(`
  CREATE TABLE IF NOT EXISTS partner_notes (
    id          SERIAL PRIMARY KEY,
    partner_id  INTEGER NOT NULL REFERENCES partners(id) ON DELETE CASCADE,
    author_id   INTEGER REFERENCES users(id) ON DELETE SET NULL,
    content     TEXT NOT NULL,
    created_at  TIMESTAMPTZ DEFAULT NOW()
  )
`).then(() => console.log("Migration OK: partner_notes")).catch(e => console.warn("Migration partner_notes:", e.message));

pool.query(`
  CREATE TABLE IF NOT EXISTS partner_tasks (
    id            SERIAL PRIMARY KEY,
    partner_id    INTEGER NOT NULL REFERENCES partners(id) ON DELETE CASCADE,
    title         TEXT NOT NULL,
    due_date      DATE,
    assigned_to   INTEGER REFERENCES users(id) ON DELETE SET NULL,
    completed     BOOLEAN DEFAULT FALSE,
    completed_at  TIMESTAMPTZ,
    created_by    INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at    TIMESTAMPTZ DEFAULT NOW()
  )
`).then(() => console.log("Migration OK: partner_tasks")).catch(e => console.warn("Migration partner_tasks:", e.message));

/* ── Mbootay : espace collaboratif interne de l'équipe ODC ──
   Séquencé : mbootay_members et mbootay_tasks référencent mbootay_projects,
   elles ne peuvent donc pas être créées en parallèle de la table parente. */
(async () => {
  try {
    await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS is_team_odc BOOLEAN DEFAULT FALSE`);
    console.log("Migration OK: users.is_team_odc");

    await pool.query(`
      CREATE TABLE IF NOT EXISTS mbootay_projects (
        id            SERIAL PRIMARY KEY,
        title         TEXT NOT NULL,
        description   TEXT,
        status        TEXT DEFAULT 'en_cours' CHECK (status IN ('non_demarre','en_cours','en_pause','termine')),
        owner_id      INTEGER REFERENCES users(id) ON DELETE SET NULL,
        partner_id    INTEGER REFERENCES partners(id) ON DELETE SET NULL,
        device_id     INTEGER REFERENCES devices(id) ON DELETE SET NULL,
        start_date    DATE,
        due_date      DATE,
        created_by    INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at    TIMESTAMPTZ DEFAULT NOW()
      )
    `);
    console.log("Migration OK: mbootay_projects");

    await pool.query(`
      CREATE TABLE IF NOT EXISTS mbootay_members (
        project_id  INTEGER NOT NULL REFERENCES mbootay_projects(id) ON DELETE CASCADE,
        user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        added_at    TIMESTAMPTZ DEFAULT NOW(),
        PRIMARY KEY (project_id, user_id)
      )
    `);
    console.log("Migration OK: mbootay_members");

    await pool.query(`
      CREATE TABLE IF NOT EXISTS mbootay_tasks (
        id            SERIAL PRIMARY KEY,
        project_id    INTEGER NOT NULL REFERENCES mbootay_projects(id) ON DELETE CASCADE,
        title         TEXT NOT NULL,
        description   TEXT,
        status        TEXT DEFAULT 'a_faire' CHECK (status IN ('a_faire','en_cours','en_pause','termine','annule')),
        priority      TEXT DEFAULT 'normale' CHECK (priority IN ('basse','normale','haute')),
        assigned_to   INTEGER REFERENCES users(id) ON DELETE SET NULL,
        due_date      DATE,
        position      INTEGER DEFAULT 0,
        created_by    INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at    TIMESTAMPTZ DEFAULT NOW(),
        completed_at  TIMESTAMPTZ
      )
    `);
    await pool.query(`ALTER TABLE mbootay_tasks DROP CONSTRAINT IF EXISTS mbootay_tasks_status_check`);
    await pool.query(`ALTER TABLE mbootay_tasks ADD CONSTRAINT mbootay_tasks_status_check CHECK (status IN ('a_faire','en_cours','en_pause','termine','annule'))`);
    console.log("Migration OK: mbootay_tasks");

    await pool.query(`
      CREATE TABLE IF NOT EXISTS mbootay_weekly_plans (
        id          SERIAL PRIMARY KEY,
        week_start  DATE NOT NULL UNIQUE,
        created_by  INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at  TIMESTAMPTZ DEFAULT NOW()
      )
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS mbootay_weekly_items (
        id          SERIAL PRIMARY KEY,
        plan_id     INTEGER NOT NULL REFERENCES mbootay_weekly_plans(id) ON DELETE CASCADE,
        parent_id   INTEGER REFERENCES mbootay_weekly_items(id) ON DELETE CASCADE,
        title       TEXT NOT NULL,
        done        BOOLEAN NOT NULL DEFAULT FALSE,
        event_date  DATE,
        position    INTEGER NOT NULL DEFAULT 0,
        created_by  INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at  TIMESTAMPTZ DEFAULT NOW()
      )
    `);
    await pool.query(`ALTER TABLE mbootay_weekly_items ADD COLUMN IF NOT EXISTS event_date DATE`);
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_mbootay_weekly_items_plan ON mbootay_weekly_items(plan_id, position)`);
    console.log("Migration OK: planning hebdomadaire Mbootay");

    await pool.query(`CREATE INDEX IF NOT EXISTS idx_mbootay_tasks_project ON mbootay_tasks(project_id)`);
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_mbootay_tasks_assigned ON mbootay_tasks(assigned_to)`);
    console.log("Migration OK: index Mbootay");
  } catch (e) {
    console.warn("Migration Mbootay:", e.message);
  }
})();

/* ── Profil utilisateur ──
   Le detail du schema vit dans migrations/profileSchema.js : la route Profil
   sait le rejouer elle-meme si une migration de demarrage a echoue. */
(async () => {
  try {
    await ensureProfileSchema();
    console.log("Migration OK: profil (users + user_avatars)");
  } catch (e) {
    console.error("Migration profil ECHOUEE — la page Profil sera indisponible :", e.message);
  }
})();

/* ── Campagnes emailing ──
   Journal par destinataire et liste d'opposition. La route Campagnes sait
   rejouer ce schema elle-meme si cette migration a echoue. */
(async () => {
  try {
    await ensureCampagnesSchema();
    console.log("Migration OK: campagnes (campagne_envois + email_optout)");
  } catch (e) {
    console.error("Migration campagnes ECHOUEE :", e.message);
  }
})();

(async () => {
  try {
    await ensureContactsPartages();
    console.log("Migration OK: contacts partages (index d'unicite leves)");
  } catch (e) {
    console.error("Migration contacts partages ECHOUEE :", e.message);
  }
})();

(async () => {
  try {
    await ensureAttestationsEnvoyees();
    console.log("Migration OK: attestations envoyees");
  } catch (e) {
    console.error("Migration attestations envoyees ECHOUEE :", e.message);
  }
})();

(async () => {
  try {
    await ensureAttestationsTerminees();
    console.log("Migration OK: attestations terminees");
  } catch (e) {
    console.error("Migration attestations terminees ECHOUEE :", e.message);
  }
})();

/* ── Modeles d'attestation ──
   Les textes et le logo qui changent d'un dispositif a l'autre. La route sait
   rejouer ce schema elle-meme si cette migration a echoue. */
(async () => {
  try {
    await ensureModelesAttestation();
    console.log("Migration OK: modeles d'attestation");
  } catch (e) {
    console.error("Migration modeles d'attestation ECHOUEE :", e.message);
  }
})();

/* ── L'identite d'une personne, separee de la ligne qui la designe ──
   Neutre au demarrage : chaque fiche recoit sa propre identite, aucun compte
   ne bouge. C'est a partir de la qu'on peut reunir sans supprimer. */
(async () => {
  try {
    const { fichesRattachees } = await ensureIdentitePersonnes();
    console.log(
      fichesRattachees
        ? `Migration OK: identite des personnes (${fichesRattachees} fiches rattachees)`
        : "Migration OK: identite des personnes"
    );
  } catch (e) {
    console.error("Migration identite des personnes ECHOUEE :", e.message);
  }
})();

/* ── « Ces deux fiches ne sont pas la meme personne » ──
   La decision humaine qui empeche un groupe de revenir indefiniment. */
(async () => {
  try {
    await ensureIdentitesDistinctes();
    console.log("Migration OK: identites distinctes");
  } catch (e) {
    console.error("Migration identites distinctes ECHOUEE :", e.message);
  }
})();

/* ── Listes importees telles quelles, et le doute consigne ── */
(async () => {
  try {
    await ensureListeTelleQuelle();
    console.log("Migration OK: listes telles quelles");
  } catch (e) {
    console.error("Migration listes telles quelles ECHOUEE :", e.message);
  }
})();

/* ── La reserve d'un partenaire : son realise au-dela de son objectif ──
   Neutre au demarrage : rien n'est libere, donc chaque partenaire est plafonne
   a son objectif et le surplus attend qu'un administrateur en dispose. */
(async () => {
  try {
    await ensureReservePartenaire();
    console.log("Migration OK: reserve des partenaires");
  } catch (e) {
    console.error("Migration reserve des partenaires ECHOUEE :", e.message);
  }
})();

/* ── Le budget, et le role Admin + qui seul y a acces ──
   L'amorcage ne lit SUPER_ADMIN_EMAILS que si personne ne porte encore le
   drapeau : un acces retire depuis l'ecran ne ressuscite pas au redemarrage,
   et un acces perdu se retrouve. */
(async () => {
  try {
    const r = await ensureBudget();
    console.log(
      r?.amorces
        ? `Migration OK: budget (${r.amorces} Admin + amorce(s) depuis SUPER_ADMIN_EMAILS)`
        : "Migration OK: budget"
    );
    if (r && !r.amorces && !r.deja) {
      console.warn(
        "[BUDGET] aucun Admin + : definissez SUPER_ADMIN_EMAILS (adresses d'administrateurs existants, separees par des virgules) puis redemarrez."
      );
    }
  } catch (e) {
    console.error("Migration budget ECHOUEE :", e.message);
  }
})();

/* ── La mesure d'audience, et son entretien ──
   Deux perimetres seulement : la page d'accueil publique et l'espace des
   beneficiaires. Les deux ont ete retires ; plus rien n'est donc mesure, mais
   l'entretien continue d'effacer le detail des anciennes visites et la page
   Audience garde l'historique. Rien n'est mesure sur la plateforme interne.

   L'entretien resume les journees finies puis oublie le detail des visites de
   plus de quatre-vingt-dix jours. Il tourne au demarrage et toutes les six
   heures : sans lui, la table de detail grossirait indefiniment, et le
   stockage Neon se paie au gigaoctet-mois.

   « unref » pour que le minuteur n'empeche pas le processus de s'arreter : un
   redeploiement n'a pas a attendre six heures. */
(async () => {
  try {
    await ensureAudience();
    console.log("Migration OK: audience");
    const passer = async () => {
      try {
        const r = await entretenirAudience();
        if (r.journees || r.visitesOubliees) {
          console.log(
            `[AUDIENCE] entretien : ${r.journees} journee(s) resumee(s), ${r.visitesOubliees} visite(s) oubliee(s)`
          );
        }
      } catch (e) {
        console.error("[AUDIENCE] entretien ECHOUE :", e.message);
      }
    };
    await passer();
    setInterval(passer, 6 * 60 * 60 * 1000).unref();
  } catch (e) {
    console.error("Migration audience ECHOUEE :", e.message);
  }
})();

/* ── Emargement par lien et QR code, autorise par partenaire ── */
(async () => {
  try {
    await ensureEmargementPartenaire();
    console.log("Migration OK: emargement par partenaire");
  } catch (e) {
    console.error("Migration emargement par partenaire ECHOUEE :", e.message);
  }
})();

/* ── Dispositifs confies aux coachs ── */
(async () => {
  try {
    await ensureCoachDevicesSchema();
    console.log("Migration OK: user_devices");
  } catch (e) {
    console.error("Migration user_devices ECHOUEE :", e.message);
  }
})();

/* ── Détails d'activité et profil participant ── */
(async () => {
  try {
    await ensureActivityDetailAndProfileSchema();
    console.log("Migration OK: activity detail & participant profile schema");
  } catch (e) {
    console.error("Migration activity detail & participant profile ECHOUEE :", e.message);
  }
})();

/* ── Checklist des activités ──
   Les tâches d'organisation d'une activité : intitulé, responsable,
   échéance et avancement. */
(async () => {
  try {
    await ensureActivityTasksSchema();
    console.log("Migration OK: checklist des activites (activity_tasks)");
  } catch (e) {
    console.error("Migration checklist des activites ECHOUEE :", e.message);
  }
})();

/* Repérage manuel des activités à corriger, visible dans la liste et la fiche. */
(async () => {
  try {
    await ensureActivityAttentionSchema();
    console.log("Migration OK: repérage des activités à corriger");
  } catch (e) {
    console.error("Migration repérage des activités ECHOUEE :", e.message);
  }
})();

(async () => {
  try {
    await ensureActivityScheduleSchema();
    console.log("Migration OK: horaires des activités");
  } catch (e) {
    console.error("Migration horaires des activités ECHOUEE :", e.message);
  }
})();

/* ── Origine du genre ──
   Distingue un genre déclaré d'un genre déduit du prénom. Voir
   migrations/genreSource.js. */
(async () => {
  try {
    await ensureGenreSource();
    console.log("Migration OK: participants.genre_source");
  } catch (e) {
    console.error("Migration participants.genre_source ECHOUEE :", e.message);
  }
})();

/* ── Journal des activités : décisions d'ODC et modifications ──
   Voir migrations/journalActivite.js. */
(async () => {
  try {
    await journalPret();
    console.log("Migration OK: journal des activités");
  } catch (e) {
    console.error("Migration journal des activités ECHOUEE :", e.message);
  }
})();

/* ── Feuilles de présence signées, jointes aux activités ──
   Voir migrations/feuillesPresence.js. */
(async () => {
  try {
    await feuillesPretes();
    console.log("Migration OK: feuilles de présence");
  } catch (e) {
    console.error("Migration feuilles de présence ECHOUEE :", e.message);
  }
})();

/* ── Formulaires mis en activité : réponses à traiter avant de compter ── */
(async () => {
  try {
    await require("./migrations/formulaireActivite").formulaireActivitePret();
    console.log("Migration OK: formulaires mis en activité");
  } catch (e) {
    console.error("Migration formulaires mis en activité ECHOUEE :", e.message);
  }
})();

/* ── Droit à l'image : autorisations signées en ligne ── */
(async () => {
  try {
    await require("./migrations/droitImage").droitImagePret();
    console.log("Migration OK: droit à l'image");
  } catch (e) {
    console.error("Migration droit à l'image ECHOUEE :", e.message);
  }
})();

/* ── Validation des activités par un administrateur ──
   Le score ne valide plus rien tout seul. Voir migrations/validationActivites.js. */
(async () => {
  try {
    await validationPrete();
    console.log("Migration OK: validation des activités");
  } catch (e) {
    console.error("Migration validation des activités ECHOUEE :", e.message);
  }
  try {
    await contreVerificationPrete();
    console.log("Migration OK: contre-vérification");
  } catch (e) {
    console.error("Migration contre-vérification ECHOUEE :", e.message);
  }
  try {
    await rattachementCoachPret();
    console.log("Migration OK: rattachements de coachs");
  } catch (e) {
    console.error("Migration rattachements de coachs ECHOUEE :", e.message);
  }
})();

/* ── Accès GOTO27 par compte ──
   Voir migrations/goto27Acces.js. */
(async () => {
  try {
    await ensureGoto27Acces();
    console.log("Migration OK: users.is_goto27");
  } catch (e) {
    console.error("Migration users.is_goto27 ECHOUEE :", e.message);
  }
})();

/* ── Index de recherche ──
   La recherche universelle balaie plusieurs tables en ILIKE. Les extensions
   pg_trgm permettent d'indexer ces motifs « contient » ; si l'extension n'est
   pas disponible sur l'hebergement, la recherche fonctionne quand meme, elle
   se contente d'un balayage sequentiel. */
(async () => {
  try {
    await pool.query(`CREATE EXTENSION IF NOT EXISTS pg_trgm`);
    const idx = [
      `CREATE INDEX IF NOT EXISTS idx_search_activities_title ON activities USING gin (title gin_trgm_ops)`,
      `CREATE INDEX IF NOT EXISTS idx_search_participants_nom ON participants USING gin (nom gin_trgm_ops)`,
      `CREATE INDEX IF NOT EXISTS idx_search_participants_prenom ON participants USING gin (prenom gin_trgm_ops)`,
      `CREATE INDEX IF NOT EXISTS idx_search_partners_name ON partners USING gin (name gin_trgm_ops)`,
      `CREATE INDEX IF NOT EXISTS idx_search_devices_name ON devices USING gin (name gin_trgm_ops)`,
      `CREATE INDEX IF NOT EXISTS idx_search_mbootay_title ON mbootay_projects USING gin (title gin_trgm_ops)`,
    ];
    for (const q of idx) await pool.query(q);
    console.log("Migration OK: index de recherche");
  } catch (e) {
    console.warn("Migration index de recherche (non bloquant):", e.message);
  }
})();

/* ===== START SERVER ===== */
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`API running on http://localhost:${PORT}`);
});
