const crypto = require("crypto");
const express = require("express");
const XLSX = require("xlsx");
const pool = require("../db");
const authMiddleware = require("../middleware/auth.middleware");
const requireAdmin = require("../middleware/role.middleware");
const { logAudit } = require("../services/audit");
const { FIN, parcourir, champsManquants, reponsesRetenues } = require("../services/parcoursFormulaire");
const { formulaireActivitePret } = require("../migrations/formulaireActivite");
const {
  COLONNES_LISTE, questionsDu, correspondanceProposee, correspondanceValide,
  lignesConformes, ligneDuFichier, classeurConforme,
} = require("../services/listeFormulaire");
const { computeAndStoreReliability } = require("../services/reliability");
const { apresModification, nomAuteur } = require("../services/journalActivite");

const router = express.Router();

const ALLOWED_FIELD_TYPES = new Set([
  "text", "email", "phone", "url", "textarea",
  "number", "scale", "date", "time",
  "select", "radio", "checkbox", "yes_no",
  "rating", "separator",
]);
const ALLOWED_CONDITION_OPERATORS = new Set([
  "eq", "neq", "contains", "starts_with", "ends_with",
  "gt", "lt", "gte", "lte", "is_empty", "is_not_empty",
]);
const DEFAULT_SETTINGS = {
  primary_color: "#0f766e",
  logo_url: "",
  header_image_url: "",
  /* Comment l'image se pose : « bandeau » (en tête, recadrée), « affiche »
     (entière, au-dessus du formulaire) ou « fond » (fond de scène, derrière
     le formulaire). */
  image_mode: "bandeau",
  open_at: null,
  close_at: null,
  submit_label: "Envoyer",
  success_message: "Merci, votre reponse a ete enregistree.",
  redirect_url: "",
  max_submissions: 0,
  one_per_email: false,
  notification_email: "",
  /* Le titre, l'introduction et les conditions d'accès de chaque page :
     [{ page, title, description, show_if }]. */
  pages: [],
};

function slugify(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

async function createUniqueSlug(client, title, formIdToIgnore = null) {
  const base = slugify(title) || "formulaire";
  let candidate = base;
  let suffix = 1;

  while (true) {
    const result = await client.query(
      `
      SELECT 1
      FROM forms
      WHERE slug = $1
      ${formIdToIgnore ? "AND id <> $2" : ""}
      LIMIT 1
      `,
      formIdToIgnore ? [candidate, formIdToIgnore] : [candidate]
    );
    if (result.rowCount === 0) return candidate;
    suffix += 1;
    candidate = `${base}-${suffix}`;
  }
}

function sanitizeRule(rule) {
  if (!rule || typeof rule !== "object") return null;
  const key = String(rule.key || "").trim();
  const operator = String(rule.operator || "eq").toLowerCase().trim();
  if (!key || !ALLOWED_CONDITION_OPERATORS.has(operator)) return null;
  const noValue = ["is_empty", "is_not_empty"].includes(operator);
  let value = noValue ? "" : rule.value;
  if (typeof value === "string") value = value.trim();
  else if (typeof value === "number" || typeof value === "boolean") value = value;
  else if (value === null || value === undefined) value = "";
  else value = String(value);
  return { key, operator, value };
}

function sanitizeShowIf(showIf) {
  if (!showIf || typeof showIf !== "object") return null;

  // Nouveau format : { logic, rules: [{key, operator, value}] }
  if (Array.isArray(showIf.rules)) {
    const rules = showIf.rules.map(sanitizeRule).filter(Boolean);
    if (!rules.length) return null;
    const logic = showIf.logic === "OR" ? "OR" : "AND";
    return { logic, rules };
  }

  // Ancien format : { key, operator, value }
  if (showIf.key) {
    const rule = sanitizeRule(showIf);
    if (!rule) return null;
    return { logic: "AND", rules: [rule] };
  }

  return null;
}

/* Les pages ne portent rien d'autre qu'un titre, une introduction et des
   conditions d'accès ; une page sans rien de tout cela n'est pas rangée. */
function sanitizePages(input) {
  if (!Array.isArray(input)) return [];
  const vues = new Set();
  const pages = [];
  for (const brut of input.slice(0, 100)) {
    const page = Math.floor(Number(brut?.page));
    if (!Number.isFinite(page) || page < 1 || vues.has(page)) continue;
    vues.add(page);
    const title = String(brut?.title || "").trim().slice(0, 200);
    const description = String(brut?.description || "").trim().slice(0, 2000);
    const show_if = sanitizeShowIf(brut?.show_if);
    if (!title && !description && !show_if) continue;
    pages.push({ page, title, description, show_if });
  }
  return pages.sort((a, b) => a.page - b.page);
}

function sanitizeSettings(input) {
  const merged = {
    ...DEFAULT_SETTINGS,
    ...(input && typeof input === "object" && !Array.isArray(input) ? input : {}),
  };

  const primary_color = String(merged.primary_color || "").trim().toLowerCase();
  const logo_url = String(merged.logo_url || "").trim();
  const header_image_url = String(merged.header_image_url || "").trim();
  const image_mode = ["bandeau", "affiche", "fond"].includes(merged.image_mode) ? merged.image_mode : "bandeau";
  const submit_label = String(merged.submit_label || "").trim();
  const success_message = String(merged.success_message || "").trim();
  const redirect_url = String(merged.redirect_url || "").trim();
  const notification_email = String(merged.notification_email || "").trim();
  const openDate = merged.open_at ? new Date(merged.open_at) : null;
  const closeDate = merged.close_at ? new Date(merged.close_at) : null;
  const open_at = openDate && !Number.isNaN(openDate.getTime()) ? openDate.toISOString() : null;
  const close_at = closeDate && !Number.isNaN(closeDate.getTime()) ? closeDate.toISOString() : null;
  const max_submissions = Math.max(0, Math.floor(Number(merged.max_submissions) || 0));
  const one_per_email = Boolean(merged.one_per_email);

  return {
    primary_color: /^#[0-9a-f]{6}$/.test(primary_color)
      ? primary_color
      : DEFAULT_SETTINGS.primary_color,
    logo_url: logo_url || "",
    header_image_url: header_image_url || "",
    image_mode,
    open_at,
    close_at,
    submit_label: submit_label || DEFAULT_SETTINGS.submit_label,
    success_message: success_message || DEFAULT_SETTINGS.success_message,
    redirect_url: redirect_url || "",
    max_submissions,
    one_per_email,
    notification_email: notification_email || "",
    pages: sanitizePages(merged.pages),
  };
}

function isFormOpen(settings) {
  const now = Date.now();
  const openAt = settings?.open_at ? Date.parse(settings.open_at) : null;
  const closeAt = settings?.close_at ? Date.parse(settings.close_at) : null;
  if (Number.isFinite(openAt) && now < openAt) {
    return {
      ok: false,
      error: `Ce formulaire ouvrira le ${new Date(openAt).toLocaleString("fr-FR")}.`,
    };
  }
  if (Number.isFinite(closeAt) && now > closeAt) {
    return {
      ok: false,
      error: `Ce formulaire est ferme depuis le ${new Date(closeAt).toLocaleString("fr-FR")}.`,
    };
  }
  return { ok: true };
}

function sanitizeFields(inputFields) {
  if (!Array.isArray(inputFields)) return [];

  const fields = inputFields
    .map((field, idx) => {
      const type = String(field?.type || "").toLowerCase().trim();
      if (!ALLOWED_FIELD_TYPES.has(type)) return null;

      const label = String(field?.label || "").trim();
      if (!label) return null;

      /* Un titre de section : il ouvre une section, qui court jusqu'au titre
         suivant. Il porte une introduction et, au besoin, les conditions
         d'accès de toute la section. Pas de réponse, donc pas de validation. */
      if (type === "separator") {
        return {
          key: `sep_${idx + 1}`,
          label,
          type,
          required: false,
          options: [],
          help_text: String(field?.help_text || "").trim().slice(0, 2000) || null,
          page: Math.max(1, Math.floor(Number(field?.page) || 1)),
          show_if: sanitizeShowIf(field?.show_if),
        };
      }

      const keyRaw = String(field?.key || "").trim();
      const key = slugify(keyRaw || label).replace(/-/g, "_") || `field_${idx + 1}`;
      const required = Boolean(field?.required);
      const placeholder = String(field?.placeholder || "").trim();
      const help_text = String(field?.help_text || "").trim();
      const default_value = String(field?.default_value ?? "").trim();
      const col_span = ["full", "half", "third", "two-thirds"].includes(field?.col_span)
        ? field.col_span : "full";

      const options = Array.isArray(field?.options)
        ? field.options.map((o) => String(o || "").trim()).filter(Boolean).slice(0, 100)
        : [];
      const hasOptions = ["select", "radio", "checkbox", "yes_no"].includes(type);

      const minVal = field?.min !== undefined && field?.min !== "" ? String(field.min) : null;
      const maxVal = field?.max !== undefined && field?.max !== "" ? String(field.max) : null;
      const minLength = field?.min_length !== undefined && field?.min_length !== "" ? Number(field.min_length) || null : null;
      const maxLength = field?.max_length !== undefined && field?.max_length !== "" ? Number(field.max_length) || null : null;

      const jump_rules = Array.isArray(field?.jump_rules)
        ? field.jump_rules
            .filter(r => r && typeof r === "object")
            /* Vers une page plus loin, ou « fin » : directement à l'envoi. */
            .map(r => ({
              value: String(r.value ?? ""),
              page: r.page === FIN ? FIN : Math.max(1, Math.floor(Number(r.page)) || 1),
            }))
            .slice(0, 20)
        : [];

      const pageValue = Number(field?.page);
      const page = Number.isFinite(pageValue) && pageValue >= 1 ? Math.floor(pageValue) : 1;
      const show_if = sanitizeShowIf(field?.show_if);

      return {
        key,
        label,
        type,
        required,
        placeholder: placeholder || null,
        help_text: help_text || null,
        default_value: default_value || null,
        col_span,
        options: hasOptions ? options : [],
        min: minVal,
        max: maxVal,
        min_length: minLength,
        max_length: maxLength,
        jump_rules,
        page,
        show_if,
      };
    })
    .filter(Boolean);

  // Dédoublonnage sur la clé (sauf separators qui peuvent se répéter)
  const dedup = [];
  const seen = new Set();
  for (const field of fields) {
    if (field.type === "separator") { dedup.push(field); continue; }
    if (seen.has(field.key)) continue;
    seen.add(field.key);
    dedup.push(field);
  }
  return dedup;
}

function sanitizeStatus(value) {
  const status = String(value || "draft").toLowerCase().trim();
  return status === "active" ? "active" : "draft";
}

function sanitizeSubmissionValues(values) {
  if (!values || typeof values !== "object" || Array.isArray(values)) return {};
  const out = {};
  for (const [k, v] of Object.entries(values)) {
    const key = String(k || "").trim();
    if (!key) continue;
    if (typeof v === "string") out[key] = v.trim();
    else if (typeof v === "number" || typeof v === "boolean") out[key] = v;
    else if (Array.isArray(v)) out[key] = v.map((item) => String(item || "").trim());
    else out[key] = String(v ?? "").trim();
  }
  return out;
}

function normalizeFieldKey(value) {
  return slugify(String(value || "")).replace(/-/g, "_");
}

function getSubmissionValueByFieldKey(values, key) {
  if (!values || typeof values !== "object" || Array.isArray(values)) return undefined;
  if (Object.prototype.hasOwnProperty.call(values, key)) return values[key];
  const normalizedKey = normalizeFieldKey(key);
  if (!normalizedKey) return undefined;
  for (const [entryKey, entryValue] of Object.entries(values)) {
    if (normalizeFieldKey(entryKey) === normalizedKey) return entryValue;
  }
  return undefined;
}

function buildExportRows(fields, submissions) {
  const orderedFields = [...fields]
    .sort((a, b) => Number(a?.page || 1) - Number(b?.page || 1))
    .map((field, idx) => {
      if (field?.type === "separator") return null;
      const key = String(field?.key || "").trim();
      const label = String(field?.label || "").trim();
      if (!key) return null;
      return { key, label: label || `Champ ${idx + 1}`, column: `${label || `Champ ${idx + 1}`} (${key})` };
    })
    .filter(Boolean);

  const knownKeySet = new Set(orderedFields.map((field) => field.key));
  const extraKeysSet = new Set();
  for (const submission of submissions) {
    const values = submission?.values && typeof submission.values === "object" ? submission.values : {};
    for (const key of Object.keys(values)) {
      if (!knownKeySet.has(key)) extraKeysSet.add(key);
    }
  }
  const extraKeys = Array.from(extraKeysSet).sort((a, b) => a.localeCompare(b));

  const rows = [];
  for (const submission of submissions) {
    const values = submission?.values && typeof submission.values === "object" ? submission.values : {};
    const row = {
      submission_id: submission.id,
      submitted_at: submission.submitted_at,
      source: submission.source || "",
      ip: submission.ip || "",
    };
    for (const field of orderedFields) {
      const value = getSubmissionValueByFieldKey(values, field.key);
      if (Array.isArray(value)) row[field.column] = value.join(" | ");
      else if (value === undefined || value === null) row[field.column] = "";
      else row[field.column] = String(value);
    }
    for (const key of extraKeys) {
      const value = values[key];
      const column = `Extra (${key})`;
      if (Array.isArray(value)) row[column] = value.join(" | ");
      else if (value === undefined || value === null) row[column] = "";
      else row[column] = String(value);
    }
    rows.push(row);
  }
  return rows;
}

/* ===== PUBLIC ===== */
router.get("/public/:slug", async (req, res) => {
  try {
    const { slug } = req.params;
    const result = await pool.query(
      `SELECT id, title, description, slug, fields, settings, status FROM forms WHERE slug = $1 LIMIT 1`,
      [slug]
    );
    const form = result.rows[0];
    if (!form || form.status !== "active") {
      return res.status(404).json({ error: "Formulaire introuvable" });
    }
    const settings = sanitizeSettings(form.settings);
    const availability = isFormOpen(settings);
    if (!availability.ok) return res.status(403).json({ error: availability.error });

    return res.json({
      id: form.id,
      title: form.title,
      description: form.description,
      slug: form.slug,
      fields: form.fields || [],
      settings,
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: "Erreur serveur" });
  }
});

/* ===== APERÇU D'UN LIEN PARTAGÉ =====
 *
 * WhatsApp, Facebook, LinkedIn… composent l'aperçu d'un lien à partir de la
 * page qu'ils reçoivent, sans exécuter de JavaScript. Le site leur servait la
 * même coquille pour toutes les adresses : le lien d'un formulaire montrait la
 * page d'accueil. Une fonction du site (frontend/api/apercu.js) leur sert
 * désormais une page d'aperçu, faite de ce qui suit.
 *
 * Répond même si le formulaire est fermé : le lien a pu circuler avant, et son
 * aperçu doit rester le sien. Seul un brouillon reste invisible.
 */
const IMAGE_DATA = /^data:(image\/(?:png|jpe?g|gif|webp));base64,([A-Za-z0-9+/=\s]+)$/i;
const adresseApi = (req) =>
  String(process.env.API_BASE_URL || `${req.protocol}://${req.get("host")}`).replace(/\/+$/, "");
const httpOuRien = (url) => (/^https?:\/\//i.test(String(url || "").trim()) ? String(url).trim() : null);

async function formulairePublie(slug) {
  const { rows } = await pool.query(
    "SELECT id, title, description, slug, settings, status FROM forms WHERE slug = $1 LIMIT 1",
    [slug]
  );
  const form = rows[0];
  return form && form.status === "active" ? form : null;
}

router.get("/public/:slug/apercu", async (req, res) => {
  try {
    const form = await formulairePublie(req.params.slug);
    if (!form) return res.status(404).json({ error: "Formulaire introuvable" });
    const settings = sanitizeSettings(form.settings);
    /* L'image d'en-tête d'abord ; téléversée, elle est rangée dans les
       réglages en « data: », qu'un robot ne sait pas lire — on la sert alors
       par sa propre adresse. Le logo à défaut. */
    let image = httpOuRien(settings.header_image_url);
    if (!image && IMAGE_DATA.test(settings.header_image_url)) {
      /* L'adresse change avec l'image : WhatsApp et Facebook gardent une
         image par adresse, longtemps. Avec une adresse fixe, un nouveau fond
         de scène ne remplaçait jamais l'ancien dans les aperçus partagés. */
      image = `${adresseApi(req)}/forms/public/${encodeURIComponent(form.slug)}/image?v=${empreinteImage(settings.header_image_url)}`;
    }
    if (!image) image = httpOuRien(settings.logo_url);
    res.set("Cache-Control", "public, max-age=300");
    res.json({
      titre: form.title,
      description: texteBrut(form.description).slice(0, 300),
      image,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

/* L'introduction est du HTML (éditeur de texte riche) : l'aperçu d'un lien
   n'en veut que le texte. Les balises s'affichaient telles quelles
   (« <p>Dans le cadre… ») sous le titre dans WhatsApp. */
function texteBrut(html) {
  return String(html || "")
    .replace(/<(br|\/p|\/div|\/li)\s*\/?>/gi, " ")
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

/* Une empreinte courte de l'image : elle change dès que l'image change. */
function empreinteImage(valeur) {
  return crypto.createHash("sha1").update(String(valeur || "")).digest("hex").slice(0, 12);
}

router.get("/public/:slug/image", async (req, res) => {
  try {
    const form = await formulairePublie(req.params.slug);
    if (!form) return res.status(404).end();
    const url = String(sanitizeSettings(form.settings).header_image_url || "");
    const externe = httpOuRien(url);
    if (externe) return res.redirect(302, externe);
    const m = IMAGE_DATA.exec(url);
    if (!m) return res.status(404).end();
    const octets = Buffer.from(m[2].replace(/\s+/g, ""), "base64");
    res.set("Content-Type", m[1].toLowerCase().replace("image/jpg", "image/jpeg"));
    /* Demandée avec l'empreinte de l'image actuelle, l'image ne changera
       jamais à cette adresse : elle peut se garder longtemps. Sans
       empreinte, ou avec celle d'une ancienne image, cinq minutes au plus. */
    res.set(
      "Cache-Control",
      req.query.v && req.query.v === empreinteImage(url) ? "public, max-age=31536000, immutable" : "public, max-age=300"
    );
    res.set("Content-Length", String(octets.length));
    res.send(octets);
  } catch (err) {
    console.error(err);
    res.status(500).end();
  }
});

router.post("/public/:slug/submissions", async (req, res) => {
  try {
    const { slug } = req.params;
    const formRes = await pool.query(
      `SELECT id, title, fields, settings, status FROM forms WHERE slug = $1 LIMIT 1`,
      [slug]
    );
    const form = formRes.rows[0];
    if (!form || form.status !== "active") {
      return res.status(404).json({ error: "Formulaire introuvable" });
    }

    const settings = sanitizeSettings(form.settings);

    // Vérification date d'ouverture/fermeture
    const availability = isFormOpen(settings);
    if (!availability.ok) return res.status(403).json({ error: availability.error });

    // Vérification limite de réponses
    if (settings.max_submissions > 0) {
      const countRes = await pool.query(
        "SELECT COUNT(*)::int AS total FROM form_submissions WHERE form_id = $1",
        [form.id]
      );
      if (countRes.rows[0].total >= settings.max_submissions) {
        return res.status(403).json({ error: "Ce formulaire a atteint le nombre maximum de reponses." });
      }
    }

    const fields = Array.isArray(form.fields) ? form.fields : [];
    /* Le parcours est recalculé ici, sur les réponses reçues : seules les
       questions réellement posées sont enregistrées et contrôlées. Une page
       ou une section dont la personne ne remplit pas les conditions ne lui
       impose rien, même si elle contient des questions obligatoires. */
    const recues = sanitizeSubmissionValues(req.body?.values);
    const parcours = parcourir(fields, settings.pages, recues);
    const values = reponsesRetenues(parcours, recues);

    // Vérification une réponse par email
    if (settings.one_per_email) {
      const emailField = fields.find((f) => f?.type === "email");
      if (emailField && emailField.key) {
        const submittedEmail = String(values[emailField.key] || "").trim().toLowerCase();
        if (submittedEmail) {
          const dupRes = await pool.query(
            `SELECT 1 FROM form_submissions WHERE form_id = $1 AND lower(values->>$2) = $3 LIMIT 1`,
            [form.id, emailField.key, submittedEmail]
          );
          if (dupRes.rowCount > 0) {
            return res.status(409).json({ error: "Une reponse a deja ete enregistree avec cet email." });
          }
        }
      }
    }

    // Validation des questions obligatoires posées
    const manquant = champsManquants(parcours, values)[0];
    if (manquant) {
      return res.status(400).json({ error: `Le champ '${manquant.label}' est requis` });
    }

    await pool.query(
      `INSERT INTO form_submissions (form_id, values, source, ip, user_agent) VALUES ($1, $2::jsonb, $3, $4, $5)`,
      [form.id, JSON.stringify(values), "public", req.ip || null, req.headers["user-agent"] || null]
    );
    logAudit(req, "SUBMIT", "forms", form.id, form.title, { via: "public_form" });

    return res.status(201).json({
      success: true,
      redirect_url: settings.redirect_url || null,
      success_message: settings.success_message,
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: "Erreur serveur" });
  }
});

/* ===== ADMIN ===== */
router.use(authMiddleware, requireAdmin);
/* Les colonnes du formulaire mis en activité doivent exister avant toute
   lecture de la liste. */
router.use((req, res, next) => {
  formulaireActivitePret().then(() => next(), next);
});

/* L'outil de l'import, sans passer par un fichier : les réponses d'un
   formulaire suivent exactement le chemin d'une liste Excel. Chargé à la
   demande pour ne pas lier les deux modules au démarrage. */
const outilsImport = () => require("./import.routes").__interne;

/* L'activité d'un formulaire, telle que les écrans la montrent. */
async function activiteDe(id) {
  if (!id) return null;
  const { rows } = await pool.query(
    `SELECT a.id, a.title, a.activity_date, a.start_time, a.end_time, a.location, a.mode,
            p.name AS partner_name
       FROM activities a LEFT JOIN partners p ON p.id = a.partner_id
      WHERE a.id = $1`,
    [id]
  );
  return rows[0] || null;
}

/* Les activités qu'on peut proposer pour un formulaire : les plus proches de
   aujourd'hui, ou celles dont le titre contient ce qui est tapé. */
router.get("/activites-proposees", async (req, res) => {
  try {
    const q = String(req.query.q || "").trim().slice(0, 100);
    const { rows } = await pool.query(
      `SELECT a.id, a.title, a.activity_date, a.start_time, a.end_time, a.location, a.mode,
              p.name AS partner_name
         FROM activities a LEFT JOIN partners p ON p.id = a.partner_id
        WHERE ($1 = '' AND a.activity_date BETWEEN CURRENT_DATE - 120 AND CURRENT_DATE + 365)
           OR ($1 <> '' AND a.title ILIKE '%' || $1 || '%')
        ORDER BY ABS(a.activity_date - CURRENT_DATE), a.id DESC
        LIMIT 60`,
      [q]
    );
    return res.json(rows);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: "Erreur serveur" });
  }
});

/* Les formulaires d'une activité, pour sa fiche. */
router.get("/par-activite/:activityId", async (req, res) => {
  try {
    const activityId = Number(req.params.activityId);
    if (!Number.isInteger(activityId) || activityId <= 0) return res.status(400).json({ error: "ID invalide" });
    const { rows } = await pool.query(
      `SELECT f.id, f.title, f.slug, f.status,
              COUNT(s.id) FILTER (WHERE s.traitee_le IS NULL)::int AS a_traiter,
              COUNT(s.id) FILTER (WHERE s.traitee_le IS NOT NULL)::int AS traitees
         FROM forms f LEFT JOIN form_submissions s ON s.form_id = f.id
        WHERE f.activity_id = $1
        GROUP BY f.id
        ORDER BY f.updated_at DESC`,
      [activityId]
    );
    return res.json(rows);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: "Erreur serveur" });
  }
});

router.get("/", async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT f.id, f.title, f.description, f.slug, f.status, f.created_at, f.updated_at,
             f.activity_id, a.title AS activity_title, a.activity_date,
             COUNT(s.id)::int AS submissions_count,
             /* Les réponses pas encore entrées dans la liste d'une activité :
                elles ne comptent nulle part tant qu'elles n'ont pas été
                traitées. */
             COUNT(s.id) FILTER (WHERE s.traitee_le IS NULL)::int AS a_traiter
      FROM forms f
      LEFT JOIN form_submissions s ON s.form_id = f.id
      LEFT JOIN activities a ON a.id = f.activity_id
      GROUP BY f.id, a.id
      ORDER BY f.updated_at DESC
    `);
    return res.json(result.rows);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: "Erreur serveur" });
  }
});

router.get("/:id", async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id) || id <= 0) return res.status(400).json({ error: "ID invalide" });

    const result = await pool.query(
      `SELECT id, title, description, slug, status, fields, settings, activity_id, created_at, updated_at FROM forms WHERE id = $1 LIMIT 1`,
      [id]
    );
    if (result.rowCount === 0) return res.status(404).json({ error: "Formulaire introuvable" });

    const stats = await pool.query(
      `SELECT COUNT(*)::int AS submissions_count,
              COUNT(*) FILTER (WHERE traitee_le IS NULL)::int AS a_traiter
         FROM form_submissions WHERE form_id = $1`,
      [id]
    );

    return res.json({
      ...result.rows[0],
      settings: sanitizeSettings(result.rows[0].settings),
      submissions_count: stats.rows[0]?.submissions_count || 0,
      a_traiter: stats.rows[0]?.a_traiter || 0,
      activite: await activiteDe(result.rows[0].activity_id),
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: "Erreur serveur" });
  }
});

router.get("/:id/submissions", async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id) || id <= 0) return res.status(400).json({ error: "ID invalide" });

    const result = await pool.query(
      `SELECT id, submitted_at, values, source, ip, user_agent, traitee_le, traitee_par_nom, traitee_activity_id
         FROM form_submissions WHERE form_id = $1 ORDER BY submitted_at DESC LIMIT 500`,
      [id]
    );
    return res.json(result.rows);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: "Erreur serveur" });
  }
});

router.delete("/:id/submissions/:submissionId", async (req, res) => {
  try {
    const id = Number(req.params.id);
    const submissionId = Number(req.params.submissionId);
    if (!Number.isFinite(id) || id <= 0 || !Number.isFinite(submissionId) || submissionId <= 0) {
      return res.status(400).json({ error: "ID invalide" });
    }
    const result = await pool.query(
      "DELETE FROM form_submissions WHERE id = $1 AND form_id = $2 RETURNING id",
      [submissionId, id]
    );
    if (result.rowCount === 0) return res.status(404).json({ error: "Reponse introuvable" });
    return res.json({ success: true });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: "Erreur serveur" });
  }
});

router.get("/:id/submissions/export.csv", async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id) || id <= 0) return res.status(400).json({ error: "ID invalide" });

    const formRes = await pool.query("SELECT id, slug, fields FROM forms WHERE id = $1 LIMIT 1", [id]);
    if (formRes.rowCount === 0) return res.status(404).json({ error: "Formulaire introuvable" });

    const submissionsRes = await pool.query(
      `SELECT id, submitted_at, values, source, ip, user_agent FROM form_submissions WHERE form_id = $1 ORDER BY submitted_at DESC LIMIT 5000`,
      [id]
    );
    const rows = buildExportRows(Array.isArray(formRes.rows[0].fields) ? formRes.rows[0].fields : [], submissionsRes.rows);
    const worksheet = XLSX.utils.json_to_sheet(rows);
    const csv = XLSX.utils.sheet_to_csv(worksheet);
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="form-${formRes.rows[0].slug}-submissions.csv"`);
    return res.send("﻿" + csv);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: "Erreur serveur" });
  }
});

router.get("/:id/submissions/export.xlsx", async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id) || id <= 0) return res.status(400).json({ error: "ID invalide" });

    const formRes = await pool.query("SELECT id, slug, fields FROM forms WHERE id = $1 LIMIT 1", [id]);
    if (formRes.rowCount === 0) return res.status(404).json({ error: "Formulaire introuvable" });

    const submissionsRes = await pool.query(
      `SELECT id, submitted_at, values, source, ip, user_agent FROM form_submissions WHERE form_id = $1 ORDER BY submitted_at DESC LIMIT 5000`,
      [id]
    );
    const rows = buildExportRows(Array.isArray(formRes.rows[0].fields) ? formRes.rows[0].fields : [], submissionsRes.rows);
    const workbook = XLSX.utils.book_new();
    const worksheet = XLSX.utils.json_to_sheet(rows);
    XLSX.utils.book_append_sheet(workbook, worksheet, "Reponses");
    const buffer = XLSX.write(workbook, { type: "buffer", bookType: "xlsx" });
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="form-${formRes.rows[0].slug}-submissions.xlsx"`);
    return res.send(buffer);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: "Erreur serveur" });
  }
});

/* ===== LE FORMULAIRE MIS EN ACTIVITÉ =====
 *
 * Un formulaire rattaché à une activité en recueille l'inscription ou
 * l'émargement. Ses réponses n'entrent pas d'elles-mêmes dans la liste de
 * présences, ni donc dans les chiffres : un administrateur les traite — il
 * dit quelle question remplit quelle colonne de la liste, regarde ce que
 * l'import ferait, tranche les doublons, puis importe. Voir
 * migrations/formulaireActivite.js.
 */

/* Rattacher (ou détacher) une activité. Les réponses déjà traitées restent
   dans l'activité où elles sont entrées. */
router.put("/:id/activite", async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: "ID invalide" });
    const brut = req.body?.activity_id;
    const activityId = brut === null || brut === "" || brut === undefined ? null : Number(brut);
    if (activityId !== null && (!Number.isInteger(activityId) || activityId <= 0)) {
      return res.status(400).json({ error: "Activité invalide" });
    }
    const activite = activityId ? await activiteDe(activityId) : null;
    if (activityId && !activite) return res.status(404).json({ error: "Activité introuvable" });

    const { rows } = await pool.query(
      "UPDATE forms SET activity_id = $1, updated_at = NOW() WHERE id = $2 RETURNING id, title, activity_id",
      [activityId, id]
    );
    if (!rows[0]) return res.status(404).json({ error: "Formulaire introuvable" });
    logAudit(req, "UPDATE", "forms", id, rows[0].title, activite
      ? { action: "mise_en_activite", activite: activite.title, activity_id: activite.id }
      : { action: "activite_detachee" });
    return res.json({ ...rows[0], activite });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: "Erreur serveur" });
  }
});

async function formulaireATraiter(id) {
  const { rows } = await pool.query(
    "SELECT id, title, slug, fields, activity_id, correspondance FROM forms WHERE id = $1",
    [id]
  );
  return rows[0] || null;
}

/* La correspondance à utiliser : celle qu'on envoie, sinon celle retenue au
   dernier traitement, sinon celle que la plateforme devine. */
function correspondanceDe(form, demandee) {
  const questions = questionsDu(form.fields);
  if (demandee && typeof demandee === "object") return correspondanceValide(demandee, questions);
  if (form.correspondance && Object.keys(form.correspondance).length) {
    return correspondanceValide(form.correspondance, questions);
  }
  return correspondanceProposee(questions, outilsImport());
}

/* Les réponses à traiter, dans l'ordre où elles sont arrivées. « jusqua »
   fige l'ensemble entre la vérification et l'import : une réponse arrivée
   entre les deux attendra le traitement suivant au lieu de décaler les
   lignes que la revue des doublons a désignées. */
async function reponsesATraiter(formId, jusqua) {
  const borne = Number.isInteger(jusqua) && jusqua > 0 ? jusqua : null;
  const { rows } = await pool.query(
    `SELECT id, values, submitted_at FROM form_submissions
      WHERE form_id = $1 AND traitee_le IS NULL AND ($2::int IS NULL OR id <= $2)
      ORDER BY id
      LIMIT 5000`,
    [formId, borne]
  );
  return rows;
}

/* Ce qu'il faut pour traiter : les questions, les colonnes de la liste, la
   correspondance proposée et combien de réponses attendent. */
router.get("/:id/traitement", async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: "ID invalide" });
    const form = await formulaireATraiter(id);
    if (!form) return res.status(404).json({ error: "Formulaire introuvable" });
    const { rows } = await pool.query(
      `SELECT COUNT(*) FILTER (WHERE traitee_le IS NULL)::int AS a_traiter,
              COUNT(*) FILTER (WHERE traitee_le IS NOT NULL)::int AS traitees,
              MAX(traitee_le) AS dernier_traitement
         FROM form_submissions WHERE form_id = $1`,
      [id]
    );
    return res.json({
      formulaire: { id: form.id, title: form.title, slug: form.slug },
      activite: await activiteDe(form.activity_id),
      questions: questionsDu(form.fields),
      colonnes: COLONNES_LISTE.map(({ champ, libelle, aide }) => ({ champ, libelle, aide: aide || null })),
      correspondance: correspondanceDe(form),
      correspondance_retenue: Boolean(form.correspondance && Object.keys(form.correspondance).length),
      ...rows[0],
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: "Erreur serveur" });
  }
});

const vrai = (v) => v === true || v === "1" || v === "true";

/**
 * Traiter les réponses : les mettre au format de la liste et les importer
 * dans l'activité du formulaire.
 *
 * En simulation, l'import est joué pour de vrai puis annulé : le compte
 * rendu (inscriptions ajoutées, déjà inscrites, doublons de la liste) est
 * exact, et rien n'est écrit. Sans simulation, la liste entre dans
 * l'activité, les réponses sont marquées traitées et la correspondance est
 * retenue pour la fois suivante.
 */
router.post("/:id/traitement", async (req, res) => {
  const client = await pool.connect();
  let enTransaction = false;
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: "ID invalide" });
    const form = await formulaireATraiter(id);
    if (!form) return res.status(404).json({ error: "Formulaire introuvable" });
    if (!form.activity_id) {
      return res.status(400).json({ error: "Rattachez d'abord ce formulaire à une activité." });
    }
    const activite = await activiteDe(form.activity_id);
    if (!activite) return res.status(400).json({ error: "L'activité de ce formulaire n'existe plus. Rattachez-le à une autre." });

    const correspondance = correspondanceDe(form, req.body?.correspondance || null);
    if (!correspondance.nom && !correspondance.prenom && !correspondance.nom_complet) {
      return res.status(400).json({ error: "Indiquez au moins la question qui donne le nom de la personne." });
    }

    const jusqua = Number(req.body?.jusqua) || null;
    const reponses = await reponsesATraiter(id, jusqua);
    if (!reponses.length) return res.status(400).json({ error: "Aucune réponse à traiter." });

    const outils = outilsImport();
    const lignes = lignesConformes(reponses, correspondance);
    const simulation = vrai(req.body?.simulation);
    const telleQuelle = vrai(req.body?.telle_quelle);
    const fusions = Array.isArray(req.body?.fusions)
      ? req.body.fusions
          .filter(Array.isArray)
          .map((e) => e.map(Number).filter(Number.isInteger))
          .filter((e) => e.length >= 2)
      : null;

    const auteur = simulation ? null : await nomAuteur(req);

    await client.query("BEGIN");
    enTransaction = true;
    const stats = await outils.importParticipantsRowsBatch(client, lignes, activite.id, { telleQuelle, fusions });

    if (simulation) {
      await client.query("ROLLBACK");
      enTransaction = false;
      return res.json({
        ...outils.compteRenduSimulation(activite, lignes, stats, {
          recognizedColumns: {}, unrecognizedColumns: [], headerRowIndex: 0,
        }),
        jusqua: reponses[reponses.length - 1].id,
        correspondance,
        /* La liste telle qu'elle va entrer, pour la relire avant. */
        apercu: lignes.slice(0, 50).map((l) => ({ ligne: l.__ligneExcel, ...ligneDuFichier(l, outils) })),
      });
    }

    /* Comme un import de fichier : le chiffre estimé à la main laisse place
       au compte réel. */
    await client.query("UPDATE activities SET participants_manual = NULL WHERE id = $1", [activite.id]);
    if (telleQuelle) await outils.consignerLeDoute(client, activite.id, stats.rapprochementsEcartes);
    await client.query(
      `UPDATE form_submissions
          SET traitee_le = NOW(), traitee_par_nom = $2, traitee_activity_id = $3
        WHERE form_id = $1 AND id = ANY($4::int[]) AND traitee_le IS NULL`,
      [id, auteur?.nom || null, activite.id, reponses.map((r) => r.id)]
    );
    await client.query("UPDATE forms SET correspondance = $1::jsonb WHERE id = $2", [JSON.stringify(correspondance), id]);
    await client.query("COMMIT");
    enTransaction = false;

    logAudit(req, "UPDATE", "activities", activite.id, activite.title, {
      action: "import_participants",
      source: "formulaire",
      formulaire: form.title,
      form_id: id,
      reponses_traitees: reponses.length,
      participants_importes: stats.imported,
      deja_inscrites: stats.duplicatesInActivity,
      fiches_creees: stats.fichesCreees,
    });
    await computeAndStoreReliability(activite.id).catch((e) => console.warn("Reliability:", e.message));
    await apresModification(req, activite.id, {
      resume: `liste du formulaire « ${form.title} » importée`,
      details: { reponses: reponses.length, inscriptions_ajoutees: stats.imported, fiches_creees: stats.fichesCreees },
    }).catch((e) => console.warn("[JOURNAL] formulaire:", e.message));

    return res.json({
      message: "Import termine avec succes",
      activite: activite.title,
      activity_id: activite.id,
      reponses_traitees: reponses.length,
      participants_importes: stats.imported,
      total_lignes: lignes.length,
      personnes_nouvelles: stats.fichesCreees,
      personnes_connues: stats.personnesConnues,
      lignes_ignorees_nom_prenom_manquants: stats.skippedMissingName,
      doublons_dans_activite: stats.duplicatesInActivity,
      doublons_reunis: stats.doublonsReunis,
      doublons: stats.doublons,
      contacts_ignores: stats.contactsIgnores,
      lignes_incompletes: stats.lignesIncompletes,
      rapprochements_ecartes: stats.rapprochementsEcartes,
    });
  } catch (err) {
    if (enTransaction) await client.query("ROLLBACK").catch(() => {});
    console.error("[FORMULAIRE TRAITEMENT]", err);
    return res.status(500).json({ error: "Le traitement de la liste a échoué." });
  } finally {
    client.release();
  }
});

/* La liste au format de la plateforme, en fichier Excel : pour la corriger
   à la main puis l'importer comme n'importe quelle liste. */
router.get("/:id/liste-conforme.xlsx", async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: "ID invalide" });
    const form = await formulaireATraiter(id);
    if (!form) return res.status(404).json({ error: "Formulaire introuvable" });
    let demandee = null;
    if (req.query.correspondance) {
      try { demandee = JSON.parse(String(req.query.correspondance)); } catch { demandee = null; }
    }
    const correspondance = correspondanceDe(form, demandee);
    const toutes = req.query.toutes === "1";
    const { rows } = toutes
      ? await pool.query("SELECT id, values FROM form_submissions WHERE form_id = $1 ORDER BY id LIMIT 5000", [id])
      : { rows: await reponsesATraiter(id, null) };
    const buffer = classeurConforme(lignesConformes(rows, correspondance), outilsImport());
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="liste-${form.slug}.xlsx"`);
    return res.send(buffer);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: "Erreur serveur" });
  }
});

/* Marquer des réponses comme traitées sans les importer d'ici : quand la
   liste a été corrigée dans Excel et importée par la fiche de l'activité. */
router.post("/:id/traitement/marquer", async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: "ID invalide" });
    const form = await formulaireATraiter(id);
    if (!form) return res.status(404).json({ error: "Formulaire introuvable" });
    const jusqua = Number(req.body?.jusqua) || null;
    const auteur = await nomAuteur(req);
    const { rowCount } = await pool.query(
      `UPDATE form_submissions
          SET traitee_le = NOW(), traitee_par_nom = $2, traitee_activity_id = $3
        WHERE form_id = $1 AND traitee_le IS NULL AND ($4::int IS NULL OR id <= $4)`,
      [id, auteur?.nom || null, form.activity_id || null, jusqua]
    );
    logAudit(req, "UPDATE", "forms", id, form.title, { action: "reponses_marquees_traitees", reponses: rowCount });
    return res.json({ marquees: rowCount });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: "Erreur serveur" });
  }
});

router.post("/", async (req, res) => {
  const client = await pool.connect();
  try {
    const title = String(req.body?.title || "").trim();
    const description = String(req.body?.description || "").trim() || null;
    const status = sanitizeStatus(req.body?.status);
    const fields = sanitizeFields(req.body?.fields);
    const settings = sanitizeSettings(req.body?.settings);
    if (!title) return res.status(400).json({ error: "Titre requis" });
    if (fields.length === 0) return res.status(400).json({ error: "Ajoutez au moins un champ" });

    await client.query("BEGIN");
    const slug = await createUniqueSlug(client, title);
    const result = await client.query(
      `INSERT INTO forms (title, description, slug, status, fields, settings, created_by)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7)
       RETURNING id, title, description, slug, status, fields, settings, created_at, updated_at`,
      [title, description, slug, status, JSON.stringify(fields), JSON.stringify(settings), req.user.id]
    );
    await client.query("COMMIT");
    return res.status(201).json(result.rows[0]);
  } catch (err) {
    await client.query("ROLLBACK");
    console.error(err);
    return res.status(500).json({ error: "Erreur serveur" });
  } finally {
    client.release();
  }
});

/* Dupliquer un formulaire */
router.post("/:id/duplicate", async (req, res) => {
  const client = await pool.connect();
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id) || id <= 0) return res.status(400).json({ error: "ID invalide" });

    const existing = await pool.query(
      "SELECT title, description, fields, settings FROM forms WHERE id = $1 LIMIT 1",
      [id]
    );
    if (existing.rowCount === 0) return res.status(404).json({ error: "Formulaire introuvable" });

    const src = existing.rows[0];
    const newTitle = `${src.title} (copie)`;
    await client.query("BEGIN");
    const slug = await createUniqueSlug(client, newTitle);
    const result = await client.query(
      `INSERT INTO forms (title, description, slug, status, fields, settings, created_by)
       VALUES ($1, $2, $3, 'draft', $4::jsonb, $5::jsonb, $6)
       RETURNING id, title, slug, status, created_at, updated_at`,
      [newTitle, src.description, slug, JSON.stringify(src.fields || []), JSON.stringify(sanitizeSettings(src.settings)), req.user.id]
    );
    await client.query("COMMIT");
    return res.status(201).json({ ...result.rows[0], submissions_count: 0 });
  } catch (err) {
    await client.query("ROLLBACK");
    console.error(err);
    return res.status(500).json({ error: "Erreur serveur" });
  } finally {
    client.release();
  }
});

/* Basculer statut actif/brouillon */
router.patch("/:id/status", async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id) || id <= 0) return res.status(400).json({ error: "ID invalide" });
    const status = sanitizeStatus(req.body?.status);
    const result = await pool.query(
      "UPDATE forms SET status = $1, updated_at = NOW() WHERE id = $2 RETURNING id, status",
      [status, id]
    );
    if (result.rowCount === 0) return res.status(404).json({ error: "Formulaire introuvable" });
    return res.json(result.rows[0]);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: "Erreur serveur" });
  }
});

router.put("/:id", async (req, res) => {
  const client = await pool.connect();
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id) || id <= 0) return res.status(400).json({ error: "ID invalide" });

    const title = String(req.body?.title || "").trim();
    const description = String(req.body?.description || "").trim() || null;
    const status = sanitizeStatus(req.body?.status);
    const fields = sanitizeFields(req.body?.fields);
    const settings = sanitizeSettings(req.body?.settings);
    if (!title) return res.status(400).json({ error: "Titre requis" });
    if (fields.length === 0) return res.status(400).json({ error: "Ajoutez au moins un champ" });

    const existing = await client.query(
      `SELECT f.id, f.slug, f.title, f.status, f.activity_id,
              EXISTS (SELECT 1 FROM form_submissions s WHERE s.form_id = f.id) AS a_des_reponses
         FROM forms f WHERE f.id = $1 LIMIT 1`,
      [id]
    );
    if (existing.rowCount === 0) return res.status(404).json({ error: "Formulaire introuvable" });

    await client.query("BEGIN");
    let slug = existing.rows[0].slug;
    /* L'adresse suit le titre tant que le formulaire n'a pas servi. Publié,
       rattaché à une activité ou déjà rempli, son lien a pu être imprimé en
       QR code ou partagé : le renommer ne doit pas le casser. */
    const lienFige = existing.rows[0].status === "active" || existing.rows[0].activity_id || existing.rows[0].a_des_reponses;
    if (title !== existing.rows[0].title && !lienFige) slug = await createUniqueSlug(client, title, id);

    const result = await client.query(
      `UPDATE forms SET title=$1, description=$2, slug=$3, status=$4, fields=$5::jsonb, settings=$6::jsonb, updated_at=NOW()
       WHERE id=$7 RETURNING id, title, description, slug, status, fields, settings, created_at, updated_at`,
      [title, description, slug, status, JSON.stringify(fields), JSON.stringify(settings), id]
    );
    await client.query("COMMIT");
    return res.json(result.rows[0]);
  } catch (err) {
    await client.query("ROLLBACK");
    console.error(err);
    return res.status(500).json({ error: "Erreur serveur" });
  } finally {
    client.release();
  }
});

router.delete("/:id", async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id) || id <= 0) return res.status(400).json({ error: "ID invalide" });
    const result = await pool.query("DELETE FROM forms WHERE id = $1 RETURNING id", [id]);
    if (result.rowCount === 0) return res.status(404).json({ error: "Formulaire introuvable" });
    return res.json({ success: true });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: "Erreur serveur" });
  }
});

module.exports = router;
