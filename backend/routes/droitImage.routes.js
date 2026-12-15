const express = require("express");
const rateLimit = require("express-rate-limit");
const pool = require("../db");
const authMiddleware = require("../middleware/auth.middleware");
const requireAdmin = require("../middleware/role.middleware");
const requireTeamOdc = require("../middleware/teamOdc.middleware");
const { logAudit } = require("../services/audit");
const { sendEmail } = require("../services/mail");
const { composerEmail } = require("./emailTemplates.routes");
const { droitImagePret } = require("../migrations/droitImage");
const {
  TEXTE_VERSION, LIENS_REPRESENTANT, texteAutorisation, signatureValide, nouvelleReference, nouveauJeton,
  pdfAutorisation, nomPropre, prenomPropre,
} = require("../services/droitImage");

/**
 * Le droit à l'image : un lien et un QR code fixes, une signature à l'écran,
 * un PDF produit à la signature.
 *
 * Côté public, sans compte : la liste des événements du moment, le texte à
 * lire, l'envoi signé, et le PDF de la personne qui vient de signer (par un
 * jeton, quelques jours). Côté plateforme : la liste des autorisations, leur
 * PDF, le retrait d'une autorisation — pour les admins et l'équipe ODC ; la
 * suppression, pour les admins seulement.
 */
const router = express.Router();

router.use(async (_req, res, next) => {
  try {
    await droitImagePret();
    next();
  } catch (e) {
    console.error("[DROIT IMAGE] migration :", e.message);
    res.status(503).json({ error: "Le droit à l'image est momentanément indisponible." });
  }
});

/* Un envoi par personne, mais toute une salle derrière la même adresse
   Wi-Fi : le plafond est large. Il arrête un robot, pas un événement. */
const limiteEnvoi = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: Number(process.env.DROIT_IMAGE_RATE_LIMIT_MAX || 400),
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Trop d'envois depuis ce réseau. Réessayez dans quelques minutes." },
});

/* Les lectures publiques (liste du moment, texte, PDF) : plus larges
   encore, elles sont légères. */
const limiteLecture = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: Number(process.env.DROIT_IMAGE_LECTURE_MAX || 3000),
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Trop de requêtes depuis ce réseau. Réessayez dans quelques minutes." },
});
router.use("/public", limiteLecture);

const JOURS_TELECHARGEMENT = 7;

const champ = (v, max = 200) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function evenementPublic(a) {
  return {
    id: a.id,
    titre: a.title,
    date: a.activity_date ? String(a.activity_date instanceof Date ? a.activity_date.toISOString() : a.activity_date).slice(0, 10) : null,
    lieu: a.location || null,
  };
}

/* ===== PUBLIC ===== */

/* Les événements du moment : ceux d'hier, d'aujourd'hui et de demain, ou en
   cours. C'est ce qu'il faut à quelqu'un qui scanne le QR code sur place ;
   la liste complète des activités n'a pas à être publique. */
router.get("/public/evenements", async (_req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT id, title, activity_date, location
         FROM activities
        WHERE activity_date IS NOT NULL
          AND COALESCE(date_fin, activity_date) >= (CURRENT_DATE - INTERVAL '1 day')
          AND activity_date <= (CURRENT_DATE + INTERVAL '1 day')
        ORDER BY activity_date, title
        LIMIT 40`
    );
    res.json({ evenements: rows.map(evenementPublic), liens_representant: LIENS_REPRESENTANT });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

/* L'événement d'un QR code propre à une activité. */
router.get("/public/evenements/:id", async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(404).json({ error: "Événement introuvable" });
    const { rows } = await pool.query("SELECT id, title, activity_date, location FROM activities WHERE id = $1", [id]);
    if (!rows[0]) return res.status(404).json({ error: "Événement introuvable" });
    res.json(evenementPublic(rows[0]));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

/* Le texte que la personne lit avant de signer : le même que celui du PDF,
   rempli avec ce qu'elle a saisi. Rien n'est enregistré. */
router.post("/public/texte", limiteEnvoi, (req, res) => {
  const b = req.body || {};
  res.json({
    version: TEXTE_VERSION,
    blocs: texteAutorisation({
      majeur: b.majeur !== false,
      nom: champ(b.nom, 80),
      prenom: champ(b.prenom, 80),
      representant_nom: champ(b.representant_nom, 80),
      representant_prenom: champ(b.representant_prenom, 80),
      representant_lien: champ(b.representant_lien, 40),
      evenement: champ(b.evenement),
      evenement_date: /^\d{4}-\d{2}-\d{2}$/.test(String(b.evenement_date || "")) ? b.evenement_date : null,
      autorise_photo: Boolean(b.autorise_photo),
      autorise_video: Boolean(b.autorise_video),
      autorise_voix: Boolean(b.autorise_voix),
    }),
  });
});

/* L'envoi signé. Tout est vérifié ici : le navigateur peut avoir été
   contourné. */
router.post("/public", limiteEnvoi, async (req, res) => {
  try {
    const b = req.body || {};
    const majeur = b.majeur !== false;
    const d = {
      majeur,
      nom: champ(b.nom, 80),
      prenom: champ(b.prenom, 80),
      telephone: champ(b.telephone, 40),
      email: champ(b.email, 120).toLowerCase(),
      adresse: champ(b.adresse, 200),
      representant_nom: majeur ? "" : champ(b.representant_nom, 80),
      representant_prenom: majeur ? "" : champ(b.representant_prenom, 80),
      representant_lien: majeur ? "" : champ(b.representant_lien, 40),
      autorise_photo: Boolean(b.autorise_photo),
      autorise_video: Boolean(b.autorise_video),
      autorise_voix: Boolean(b.autorise_voix),
      fait_a: champ(b.fait_a, 80),
      evenement: champ(b.evenement),
      evenement_date: null,
      activity_id: null,
    };

    /* L'événement : une activité de la plateforme, ou un intitulé libre. */
    const activiteId = Number(b.activity_id);
    if (Number.isInteger(activiteId) && activiteId > 0) {
      const { rows } = await pool.query("SELECT id, title, activity_date, location FROM activities WHERE id = $1", [activiteId]);
      if (rows[0]) {
        const e = evenementPublic(rows[0]);
        d.activity_id = e.id;
        d.evenement = champ([e.titre, e.lieu].filter(Boolean).join(", "));
        d.evenement_date = e.date;
      }
    }
    if (!d.activity_id && /^\d{4}-\d{2}-\d{2}$/.test(String(b.evenement_date || ""))) d.evenement_date = b.evenement_date;

    const manque = [];
    if (!d.evenement) manque.push("l'événement");
    if (!d.nom || !d.prenom) manque.push(majeur ? "vos nom et prénom" : "les nom et prénom de l'enfant");
    if (!majeur && (!d.representant_nom || !d.representant_prenom)) manque.push("vos nom et prénom (représentant légal)");
    if (!majeur && !LIENS_REPRESENTANT.includes(d.representant_lien)) manque.push("votre lien avec l'enfant");
    if (!d.telephone || d.telephone.replace(/\D/g, "").length < 7) manque.push("un numéro de téléphone");
    if (d.email && !EMAIL.test(d.email)) manque.push("une adresse e-mail valide (ou aucune)");
    if (!d.autorise_photo && !d.autorise_video && !d.autorise_voix) manque.push("au moins une autorisation (photo, vidéo ou voix)");
    if (!d.fait_a) manque.push("le lieu de signature");
    if (b.accepte !== true) manque.push("votre accord sur le texte");
    if (manque.length) return res.status(400).json({ error: `Il manque ${manque.join(", ")}.` });

    const signature = signatureValide(b.signature);
    if (!signature) return res.status(400).json({ error: "La signature est illisible : signez de nouveau dans le cadre." });

    const signeLe = new Date();
    const jeton = nouveauJeton();
    let reference = nouvelleReference();
    for (let essai = 0; essai < 3; essai += 1) {
      const { rowCount } = await pool.query("SELECT 1 FROM droits_image WHERE reference = $1", [reference]);
      if (!rowCount) break;
      reference = nouvelleReference();
    }
    const pdf = await pdfAutorisation({ ...d, reference, signature, signe_le: signeLe });

    const { rows } = await pool.query(
      `INSERT INTO droits_image (reference, jeton, activity_id, evenement, evenement_date, majeur, nom, prenom, telephone, email,
         adresse, representant_nom, representant_prenom, representant_lien, autorise_photo, autorise_video, autorise_voix,
         fait_a, signature_png, texte_version, pdf, ip, user_agent, signe_le)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24)
       RETURNING id`,
      [reference, jeton, d.activity_id, d.evenement, d.evenement_date, majeur, nomPropre(d.nom), prenomPropre(d.prenom),
        d.telephone, d.email || null, d.adresse || null, d.representant_nom ? nomPropre(d.representant_nom) : null,
        d.representant_prenom ? prenomPropre(d.representant_prenom) : null, d.representant_lien || null,
        d.autorise_photo, d.autorise_video, d.autorise_voix, d.fait_a, signature, TEXTE_VERSION, pdf,
        req.ip || null, String(req.headers["user-agent"] || "").slice(0, 300) || null, signeLe]
    );

    /* La copie par e-mail : un plus, jamais une condition. Un envoi qui
       échoue n'annule pas la signature. */
    let copie = false;
    if (d.email) {
      try {
        const qui = majeur ? prenomPropre(d.prenom) : prenomPropre(d.representant_prenom);
        const html = composerEmail({
          apercu: `Votre autorisation de droit à l'image — ${d.evenement}`,
          body_html: `<p style="margin:0 0 12px">Bonjour ${qui.replace(/[<>&"]/g, "")},</p>
<p style="margin:0 0 12px">Vous trouverez en pièce jointe ${majeur ? "votre autorisation" : "l'autorisation parentale"} d'utilisation de l'image signée pour l'événement « ${d.evenement.replace(/[<>&"]/g, "")} ».</p>
<p style="margin:0 0 12px">Référence : <strong>${reference}</strong>. Gardez ce message : il vous permet de demander à tout moment l'accès à vos données ou le retrait de votre autorisation.</p>`,
        });
        const envoi = await sendEmail({
          toEmail: d.email,
          toName: `${prenomPropre(majeur ? d.prenom : d.representant_prenom)} ${nomPropre(majeur ? d.nom : d.representant_nom)}`,
          subject: `Votre autorisation de droit à l'image — ${d.evenement}`.slice(0, 150),
          html,
          attachments: [{ filename: `autorisation-droit-image-${reference}.pdf`, content: pdf, contentType: "application/pdf" }],
        });
        /* sendEmail rend le nom du service utilisé, « aucun » si aucun
           n'est configuré, et lève une erreur en cas d'échec. */
        copie = Boolean(envoi) && envoi !== "aucun";
        if (copie) await pool.query("UPDATE droits_image SET copie_envoyee = TRUE WHERE id = $1", [rows[0].id]);
      } catch (e) {
        console.error("[DROIT IMAGE] copie e-mail :", e.message);
      }
    }

    res.status(201).json({ reference, jeton, copie_envoyee: copie });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "L'enregistrement a échoué. Réessayez dans un instant." });
  }
});

/* Le PDF de la personne qui vient de signer : sa référence et son jeton,
   pendant quelques jours. Ensuite, elle le demande à l'ODC. */
router.get("/public/:reference/pdf", async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT reference, pdf FROM droits_image
        WHERE reference = $1 AND jeton = $2 AND retire_le IS NULL
          AND signe_le > NOW() - ($3 || ' days')::interval`,
      [String(req.params.reference || ""), String(req.query.jeton || ""), String(JOURS_TELECHARGEMENT)]
    );
    if (!rows[0]) return res.status(404).json({ error: "Document introuvable ou lien expiré." });
    res.set("Content-Type", "application/pdf");
    res.set("Content-Disposition", `attachment; filename="autorisation-droit-image-${rows[0].reference}.pdf"`);
    res.set("Cache-Control", "private, no-store");
    res.send(rows[0].pdf);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

/* ===== PLATEFORME : admins et équipe ODC ===== */
router.use(authMiddleware, requireTeamOdc);

const COLONNES_LISTE = `d.id, d.reference, d.activity_id, d.evenement, d.evenement_date, d.majeur, d.nom, d.prenom, d.telephone, d.email,
  d.representant_nom, d.representant_prenom, d.representant_lien, d.autorise_photo, d.autorise_video, d.autorise_voix,
  d.fait_a, d.texte_version, d.copie_envoyee, d.signe_le, d.retire_le, d.retire_par_nom, d.retire_motif`;

router.get("/", async (req, res) => {
  try {
    const conditions = [];
    const valeurs = [];
    const q = champ(req.query.q, 80);
    if (q) {
      valeurs.push(`%${q.toLowerCase()}%`);
      conditions.push(`(lower(d.nom || ' ' || d.prenom) LIKE $${valeurs.length} OR lower(d.prenom || ' ' || d.nom) LIKE $${valeurs.length}
        OR lower(COALESCE(d.email,'')) LIKE $${valeurs.length} OR COALESCE(d.telephone,'') LIKE $${valeurs.length}
        OR lower(d.reference) LIKE $${valeurs.length} OR lower(COALESCE(d.representant_nom,'')) LIKE $${valeurs.length})`);
    }
    const evenement = champ(req.query.evenement);
    if (evenement) {
      valeurs.push(evenement);
      conditions.push(`d.evenement = $${valeurs.length}`);
    }
    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    const [liste, totaux, evenements] = await Promise.all([
      pool.query(`SELECT ${COLONNES_LISTE} FROM droits_image d ${where} ORDER BY d.signe_le DESC LIMIT 1000`, valeurs),
      pool.query(`SELECT COUNT(*)::int AS total,
                         COUNT(*) FILTER (WHERE NOT majeur)::int AS mineurs,
                         COUNT(*) FILTER (WHERE retire_le IS NOT NULL)::int AS retirees,
                         COUNT(*) FILTER (WHERE signe_le >= date_trunc('month', NOW()))::int AS ce_mois
                    FROM droits_image`),
      pool.query(`SELECT evenement, MAX(evenement_date) AS date, COUNT(*)::int AS total
                    FROM droits_image GROUP BY evenement ORDER BY MAX(signe_le) DESC LIMIT 200`),
    ]);
    res.json({ autorisations: liste.rows, totaux: totaux.rows[0], evenements: evenements.rows });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

/* Les activités qu'on peut associer à un QR code dédié : les plus proches
   d'aujourd'hui, passées ou à venir. */
router.get("/activites", async (_req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT id, title, activity_date, location FROM activities
        WHERE activity_date IS NOT NULL AND activity_date BETWEEN CURRENT_DATE - INTERVAL '30 days' AND CURRENT_DATE + INTERVAL '90 days'
        ORDER BY ABS(activity_date - CURRENT_DATE), activity_date DESC
        LIMIT 100`
    );
    res.json(rows.map(evenementPublic));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

router.get("/:id/pdf", async (req, res) => {
  try {
    const { rows } = await pool.query("SELECT reference, nom, prenom, pdf FROM droits_image WHERE id = $1", [Number(req.params.id) || 0]);
    if (!rows[0]) return res.status(404).json({ error: "Autorisation introuvable" });
    const nomFichier = `droit-image-${rows[0].reference}-${rows[0].nom}-${rows[0].prenom}`
      .normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9-]+/g, "-");
    res.set("Content-Type", "application/pdf");
    res.set("Content-Disposition", `${req.query.telecharger ? "attachment" : "inline"}; filename="${nomFichier}.pdf"`);
    res.set("Cache-Control", "private, no-store");
    res.send(rows[0].pdf);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

/* La personne revient sur son accord : on le note, on ne supprime rien. */
router.post("/:id/retrait", async (req, res) => {
  try {
    const motif = champ(req.body?.motif, 300) || null;
    const { rows } = await pool.query(
      `UPDATE droits_image SET retire_le = NOW(), retire_par_nom = $2, retire_motif = $3
        WHERE id = $1 AND retire_le IS NULL RETURNING id, reference, nom, prenom`,
      [Number(req.params.id) || 0, req.user?.full_name || null, motif]
    );
    if (!rows[0]) return res.status(404).json({ error: "Autorisation introuvable ou déjà retirée" });
    logAudit(req, "UPDATE", "droits_image", rows[0].id, `${rows[0].reference} ${rows[0].prenom} ${rows[0].nom}`, { retrait: true, motif });
    res.json({ success: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

/* Supprimer : pour une saisie d'essai ou une demande d'effacement. */
router.delete("/:id", requireAdmin, async (req, res) => {
  try {
    const { rows } = await pool.query("DELETE FROM droits_image WHERE id = $1 RETURNING id, reference, nom, prenom", [Number(req.params.id) || 0]);
    if (!rows[0]) return res.status(404).json({ error: "Autorisation introuvable" });
    logAudit(req, "DELETE", "droits_image", rows[0].id, `${rows[0].reference} ${rows[0].prenom} ${rows[0].nom}`);
    res.json({ success: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

module.exports = router;
