const express = require("express");
const pool = require("../db");
const authMiddleware = require("../middleware/auth.middleware");
const requireAdmin = require("../middleware/role.middleware");
const requireAdminPin = require("../middleware/pin.middleware");
const { logAudit } = require("../services/audit");

const { ensureEmargementPartenaire } = require("../migrations/emargementPartenaire");
const { ensureIdentitePersonnes } = require("../migrations/identitePersonnes");
const { ensureReservePartenaire } = require("../migrations/reservePartenaire");
const { plafonnerObjectif } = require("../services/reservePartenaire");

const { RETENU_PAR_ACTIVITE } = require("../services/retenuCoach");
const { journalPret } = require("../migrations/journalActivite");
const { comptee } = require("../services/activitesRejetees");
const router = express.Router();

/* Les comptes s'appuient sur RETENU_PAR_ACTIVITE, qui écarte les activités
   rejetées tant qu'elles ne sont pas revalidées : la règle lit
   validation_type, que pose la migration du journal. */
router.use(async (_req, _res, next) => {
  try {
    await journalPret();
  } catch (e) {
    console.warn("[PARTNERS] journal pas prêt :", e.message);
  }
  next();
});

/* Si une migration de demarrage a echoue, ces ecrans tomberaient sur
   « colonne inconnue » sans rien expliquer. On les rejoue une fois, comme
   ailleurs dans la plateforme. */
let schemaRejoue = false;
async function avecSchema(travail) {
  try {
    return await travail();
  } catch (err) {
    const incomplet = err?.code === "42703" || err?.code === "42P01";
    if (!incomplet || schemaRejoue) throw err;
    schemaRejoue = true;
    console.warn("[PARTENAIRES] schéma incomplet, migrations rejouées");
    await ensureEmargementPartenaire();
    await ensureIdentitePersonnes();
    await ensureReservePartenaire();
    return travail();
  }
}

/* Deux chiffres, pas un.
 *
 * « beneficiaries_count » compte des lignes de liste de presence : une
 * personne revenue sur quatre modules du partenaire en fait quatre. C'est le
 * bon chiffre pour « combien de seances ont ete suivies ».
 *
 * « personnes_distinctes » compte des personnes. C'est le bon chiffre pour
 * « combien de gens avons-nous formes ».
 *
 * Un seul nombre portait les deux sens, et il donnait le second en laissant
 * lire le premier. C'est la meme confusion qui a rendu incomprehensible
 * qu'une activite passe de 302 a 279 sans que personne ne soit parti ; elle
 * est levee pour les activites, elle l'est ici aussi.
 *
 * L'agregation passe par une sous-requete plutot que par des jointures a plat
 * pour que le compte des activites ne soit pas gonfle par celui des
 * inscriptions, et inversement. */
/* Ce qu'a réalisé un partenaire : ses propres activités, et celles des coachs
   qui lui sont rattachés — un coach déclare sans partenaire sur l'activité,
   c'est son compte qui porte le rattachement. Le tableau de bord et le budget
   comptaient déjà ainsi ; cette page ne voyait que la première moitié.
   « _coachs » isole ce qui a été fait par les coachs, pour l'afficher à part. */
const COMPTES_PAR_PARTENAIRE = `
  SELECT c.partner_id, c.activites, c.participations, c.activites_coachs,
         c.participations_coachs, c.reserve_coachs,
         COALESCE(pe.personnes, 0)::int AS personnes
  FROM (
    SELECT COALESCE(a.partner_id, uc.partner_id) AS partner_id,
           COUNT(*)::int AS activites,
           /* Pour une activité de coach, la seule part retenue dans son
              objectif : le surplus d'un coach ne compte pas non plus pour son
              partenaire. Voir services/retenuCoach.js. */
           COALESCE(SUM(r.retenu), 0)::int AS participations,
           COUNT(*) FILTER (WHERE r.coach_id IS NOT NULL)::int AS activites_coachs,
           COALESCE(SUM(r.retenu) FILTER (WHERE r.coach_id IS NOT NULL), 0)::int AS participations_coachs,
           COALESCE(SUM(r.participations - r.retenu), 0)::int AS reserve_coachs
    FROM activities a
    LEFT JOIN users uc ON uc.id = a.coach_id
    JOIN (${RETENU_PAR_ACTIVITE}) r ON r.activity_id = a.id
    WHERE COALESCE(a.partner_id, uc.partner_id) IS NOT NULL
    GROUP BY 1
  ) c
  LEFT JOIN (
    SELECT COALESCE(a.partner_id, uc.partner_id) AS partner_id,
           COUNT(DISTINCT COALESCE(pa.personne_id, -pa.id))::int AS personnes
    FROM activities a
    LEFT JOIN users uc ON uc.id = a.coach_id
    JOIN activity_participants ap ON ap.activity_id = a.id
    JOIN participants pa ON pa.id = ap.participant_id
    /* Les personnes, comme les participations : sans les activités
       rejetées en attente de validation. */
    WHERE ${comptee("a")}
    GROUP BY 1
  ) pe ON pe.partner_id = c.partner_id
`;

/* Le détail par coach, pour l'administrateur : ce que chacun a réalisé, la
   part retenue dans l'objectif qui lui a été confié, et la réserve.
   « is_active » et non « status » : c'est la colonne qui existe sur users. */
const REALISE_PAR_COACH = `
  SELECT u.id, u.full_name, u.email,
         CASE WHEN COALESCE(u.is_active, TRUE) THEN 'active' ELSE 'inactive' END AS status,
         COALESCE(u.objective_beneficiaries, 0)::int AS objective_beneficiaries,
         COUNT(a.id)::int AS activites,
         COALESCE(SUM(r.participations), 0)::int AS participations,
         COALESCE(SUM(r.retenu), 0)::int AS retenues,
         COALESCE(SUM(r.participations - r.retenu), 0)::int AS en_reserve,
         MAX(a.activity_date) AS derniere_activite
  FROM users u
  LEFT JOIN activities a ON a.coach_id = u.id
  LEFT JOIN (${RETENU_PAR_ACTIVITE}) r ON r.activity_id = a.id
  WHERE u.role = 'coach' AND u.partner_id = $1
  GROUP BY u.id
  ORDER BY COALESCE(SUM(r.retenu), 0) DESC, u.full_name
`;

/* Le plafond et la reserve, joints a la fiche.
 *
 * L'objectif se mesure en participations — c'est ainsi depuis toujours, et le
 * compte des personnes distinctes est affiche a cote sans entrer dans ce
 * calcul. On ne touche pas a « beneficiaries_count » : il reste le compte brut,
 * lisible partout ailleurs. Ce qui est plafonne, c'est ce qu'on porte au credit
 * du partenaire, et il vit dans son propre objet pour qu'aucun ecran ne
 * confonde les deux. */
function avecReserve(ligne) {
  return {
    ...ligne,
    reserve: plafonnerObjectif({
      objectif: ligne.objective_beneficiaries,
      realise: ligne.beneficiaries_count,
      reserve_activee: ligne.reserve_activee,
    }),
  };
}

/* ===== GET ALL PARTNERS ===== */
router.get("/", authMiddleware, requireAdmin, async (req, res) => {
  try {
    const result = await avecSchema(() => pool.query(
      `
      SELECT
        p.*,
        COALESCE(c.activites, 0) AS activities_count,
        COALESCE(c.participations, 0) AS beneficiaries_count,
        COALESCE(c.personnes, 0) AS personnes_distinctes,
        COALESCE(c.activites_coachs, 0) AS coach_activities_count,
        COALESCE(c.participations_coachs, 0) AS coach_beneficiaries_count,
        COALESCE(c.reserve_coachs, 0) AS coach_reserve_count,
        COALESCE((
          SELECT SUM(u.objective_beneficiaries)
          FROM users u
          WHERE u.partner_id = p.id AND u.role = 'coach' AND u.objective_beneficiaries IS NOT NULL
        ), 0)::int AS coaches_objective_allocated,
        (
          SELECT COUNT(*)
          FROM users u
          WHERE u.partner_id = p.id AND u.role = 'coach'
        )::int AS coaches_count
      FROM partners p
      LEFT JOIN (${COMPTES_PAR_PARTENAIRE}) c ON c.partner_id = p.id
      ORDER BY p.name
      `
    ));
    res.json(result.rows.map(avecReserve));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

/* ===== GET ONE PARTNER ===== */
router.get("/:id", authMiddleware, requireAdmin, async (req, res) => {
  try {
    const result = await avecSchema(() => pool.query(
      `
      SELECT
        p.*,
        COALESCE(c.activites, 0) AS activities_count,
        COALESCE(c.participations, 0) AS beneficiaries_count,
        COALESCE(c.personnes, 0) AS personnes_distinctes,
        COALESCE(c.activites_coachs, 0) AS coach_activities_count,
        COALESCE(c.participations_coachs, 0) AS coach_beneficiaries_count,
        COALESCE(c.reserve_coachs, 0) AS coach_reserve_count
      FROM partners p
      LEFT JOIN (${COMPTES_PAR_PARTENAIRE}) c ON c.partner_id = p.id
      WHERE p.id = $1
      `,
      [req.params.id]
    ));
    if (!result.rows.length) return res.status(404).json({ error: "Partenaire introuvable" });
    const coachs = await pool.query(REALISE_PAR_COACH, [req.params.id]);
    res.json({ ...avecReserve(result.rows[0]), coachs: coachs.rows });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

/* ===== LIBÉRER (OU REMETTRE) LA RÉSERVE =====
 *
 * Le surplus d'un partenaire n'est pas compte tant qu'un administrateur ne l'a
 * pas decide. Cette route porte cette decision, et elle seule : rien n'est
 * recalcule, aucune inscription n'est touchee, aucun compte ne bouge. Ce qui
 * change, c'est la part du reel qu'on porte au credit du partenaire.
 *
 * Le PIN est demande comme pour la modification de l'objectif lui-meme : les
 * deux deplacent le meme indicateur, l'un par le haut, l'autre par le bas.
 *
 * Le geste est reversible dans les deux sens. « activer: 0 » remet tout en
 * reserve ; c'est voulu, une liberation faite trop tot doit pouvoir etre
 * reprise sans passer par la base. */
router.post("/:id/reserve", authMiddleware, requireAdmin, requireAdminPin, async (req, res) => {
  try {
    const { id } = req.params;
    const { tout = false } = req.body || {};

    const actuel = await avecSchema(() => pool.query(
      `
      SELECT p.id, p.name, p.objective_beneficiaries, p.reserve_activee,
             COALESCE(c.participations, 0) AS beneficiaries_count
      FROM partners p
      LEFT JOIN (${COMPTES_PAR_PARTENAIRE}) c ON c.partner_id = p.id
      WHERE p.id = $1
      `,
      [id]
    ));
    if (!actuel.rows.length) return res.status(404).json({ error: "Partenaire introuvable" });

    const partenaire = actuel.rows[0];
    const avant = plafonnerObjectif({
      objectif: partenaire.objective_beneficiaries,
      realise: partenaire.beneficiaries_count,
      reserve_activee: partenaire.reserve_activee,
    });

    /* Sans objectif chiffre il n'y a pas de plafond, donc rien a liberer. Le
       dire plutot que d'enregistrer un zero qui n'aura aucun effet. */
    if (avant.objectif === 0) {
      return res.status(400).json({
        error: "Ce partenaire n'a pas d'objectif chiffré : son réalisé est déjà compté en entier.",
      });
    }

    /* « tout » vaut le surplus au moment du clic, pas une valeur figee : si le
       realise a bouge depuis l'affichage, c'est le chiffre du moment qui
       compte. */
    const demande = tout
      ? avant.surplus
      : Math.floor(Number(req.body?.activer));

    if (!Number.isFinite(demande) || demande < 0) {
      return res.status(400).json({ error: "Nombre à activer invalide" });
    }
    if (demande > avant.surplus) {
      return res.status(400).json({
        error: avant.surplus === 0
          ? "Ce partenaire n'a pas dépassé son objectif : il n'y a rien en réserve."
          : `La réserve ne contient que ${avant.surplus} participation${avant.surplus > 1 ? "s" : ""}.`,
        surplus: avant.surplus,
      });
    }

    /* Le jeton ne porte que l'identifiant, le role et le partenaire : le nom se
       relit, comme dans la validation d'une liste. */
    const qui = await pool.query("SELECT full_name FROM users WHERE id = $1", [req.user.id]);

    const maj = await avecSchema(() => pool.query(
      `
      UPDATE partners
      SET reserve_activee         = $1,
          reserve_activee_le      = CASE WHEN $1 > 0 THEN NOW() ELSE NULL END,
          reserve_activee_par     = CASE WHEN $1 > 0 THEN $2::int ELSE NULL END,
          reserve_activee_par_nom = CASE WHEN $1 > 0 THEN $3::text ELSE NULL END
      WHERE id = $4
      RETURNING *
      `,
      [demande, req.user.id, qui.rows[0]?.full_name || null, id]
    ));

    const apres = plafonnerObjectif({
      objectif: partenaire.objective_beneficiaries,
      realise: partenaire.beneficiaries_count,
      reserve_activee: demande,
    });

    if (avant.reserve_activee !== apres.reserve_activee) {
      logAudit(req, "UPDATE", "partners", Number(id), partenaire.name, {
        motif: demande > avant.reserve_activee
          ? "réserve activée : du surplus entre dans les indicateurs"
          : "réserve remise de côté : du surplus sort des indicateurs",
        objectif: avant.objectif,
        realise_brut: avant.brut,
        modifications: {
          reserve_activee: { avant: avant.reserve_activee, apres: apres.reserve_activee },
          realise_retenu: { avant: avant.retenu, apres: apres.retenu },
        },
      });
    }

    res.json({ ...maj.rows[0], beneficiaries_count: partenaire.beneficiaries_count, reserve: apres });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

/* ===== TIMELINE (activités + notes + tâches + changements de statut) ===== */
router.get("/:id/timeline", authMiddleware, requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const [activitiesRes, notesRes, tasksRes, stageChangesRes] = await Promise.all([
      pool.query(
        `SELECT a.id, a.title, a.activity_date AS date, a.reliability_score, a.reliability_status,
                a.coach_id, uc.full_name AS coach_name
         FROM activities a LEFT JOIN users uc ON uc.id = a.coach_id
         WHERE COALESCE(a.partner_id, uc.partner_id) = $1 ORDER BY a.activity_date DESC`,
        [id]
      ),
      pool.query(
        `SELECT pn.id, pn.content, pn.created_at AS date, u.full_name AS author_name
         FROM partner_notes pn LEFT JOIN users u ON u.id = pn.author_id
         WHERE pn.partner_id = $1 ORDER BY pn.created_at DESC`,
        [id]
      ),
      pool.query(
        `SELECT pt.id, pt.title, pt.due_date, pt.completed, pt.completed_at, pt.created_at AS date,
                u.full_name AS assigned_name
         FROM partner_tasks pt LEFT JOIN users u ON u.id = pt.assigned_to
         WHERE pt.partner_id = $1 ORDER BY pt.created_at DESC`,
        [id]
      ),
      pool.query(
        `SELECT id, user_full_name, details, created_at AS date
         FROM audit_logs
         WHERE resource = 'partners' AND resource_id = $1
           AND details->'modifications'->'pipeline_stage' IS NOT NULL
         ORDER BY created_at DESC`,
        [id]
      ),
    ]);

    const events = [
      ...activitiesRes.rows.map((a) => ({ type: "activity", date: a.date, data: a })),
      ...notesRes.rows.map((n) => ({ type: "note", date: n.date, data: n })),
      ...tasksRes.rows.map((t) => ({ type: "task", date: t.date, data: t })),
      ...stageChangesRes.rows.map((s) => ({
        type: "stage_change",
        date: s.date,
        data: {
          user_full_name: s.user_full_name,
          avant: s.details?.modifications?.pipeline_stage?.avant,
          apres: s.details?.modifications?.pipeline_stage?.apres,
        },
      })),
    ];
    events.sort((a, b) => new Date(b.date) - new Date(a.date));
    res.json(events);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

/* ===== CHANGER LE STADE DU PIPELINE (drag & drop Kanban) ===== */
router.patch("/:id/pipeline-stage", authMiddleware, requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { pipeline_stage } = req.body;
    const valid = ["prospect", "actif", "a_relancer", "dormant"];
    if (!valid.includes(pipeline_stage)) {
      return res.status(400).json({ error: "Stade invalide" });
    }

    const before = await pool.query("SELECT name, pipeline_stage FROM partners WHERE id = $1", [id]);
    if (!before.rows.length) return res.status(404).json({ error: "Partenaire introuvable" });

    const result = await pool.query(
      "UPDATE partners SET pipeline_stage = $1 WHERE id = $2 RETURNING *",
      [pipeline_stage, id]
    );
    const updated = result.rows[0];

    if (before.rows[0].pipeline_stage !== pipeline_stage) {
      logAudit(req, "UPDATE", "partners", id, updated.name, {
        modifications: {
          pipeline_stage: { avant: before.rows[0].pipeline_stage, apres: pipeline_stage },
        },
      });
    }
    res.json(updated);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

/* ===== NOTES INTERNES ===== */
router.get("/:id/notes", authMiddleware, requireAdmin, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT pn.*, u.full_name AS author_name
       FROM partner_notes pn LEFT JOIN users u ON u.id = pn.author_id
       WHERE pn.partner_id = $1 ORDER BY pn.created_at DESC`,
      [req.params.id]
    );
    res.json(result.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

router.post("/:id/notes", authMiddleware, requireAdmin, async (req, res) => {
  try {
    const content = (req.body?.content || "").trim();
    if (!content) return res.status(400).json({ error: "Contenu requis" });
    const result = await pool.query(
      `INSERT INTO partner_notes (partner_id, author_id, content) VALUES ($1,$2,$3) RETURNING *`,
      [req.params.id, req.user.id, content]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

router.delete("/:id/notes/:noteId", authMiddleware, requireAdmin, async (req, res) => {
  try {
    await pool.query("DELETE FROM partner_notes WHERE id = $1 AND partner_id = $2", [
      req.params.noteId,
      req.params.id,
    ]);
    res.json({ success: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

/* ===== TÂCHES DE SUIVI ===== */
router.get("/:id/tasks", authMiddleware, requireAdmin, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT pt.*, u.full_name AS assigned_name
       FROM partner_tasks pt LEFT JOIN users u ON u.id = pt.assigned_to
       WHERE pt.partner_id = $1
       ORDER BY pt.completed ASC, pt.due_date ASC NULLS LAST, pt.created_at DESC`,
      [req.params.id]
    );
    res.json(result.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

router.post("/:id/tasks", authMiddleware, requireAdmin, async (req, res) => {
  try {
    const title = (req.body?.title || "").trim();
    if (!title) return res.status(400).json({ error: "Titre requis" });
    const { due_date = null, assigned_to = null } = req.body;
    const result = await pool.query(
      `INSERT INTO partner_tasks (partner_id, title, due_date, assigned_to, created_by)
       VALUES ($1,$2,$3,$4,$5) RETURNING *`,
      [req.params.id, title, due_date || null, assigned_to || null, req.user.id]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

router.patch("/:id/tasks/:taskId", authMiddleware, requireAdmin, async (req, res) => {
  try {
    const completed = Boolean(req.body?.completed);
    const result = await pool.query(
      `UPDATE partner_tasks
       SET completed = $1, completed_at = CASE WHEN $1 THEN NOW() ELSE NULL END
       WHERE id = $2 AND partner_id = $3 RETURNING *`,
      [completed, req.params.taskId, req.params.id]
    );
    if (!result.rows.length) return res.status(404).json({ error: "Tâche introuvable" });
    res.json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

router.delete("/:id/tasks/:taskId", authMiddleware, requireAdmin, async (req, res) => {
  try {
    await pool.query("DELETE FROM partner_tasks WHERE id = $1 AND partner_id = $2", [
      req.params.taskId,
      req.params.id,
    ]);
    res.json({ success: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

/* ===== CREATE PARTNER ===== */
router.post("/", authMiddleware, requireAdmin, requireAdminPin, async (req, res) => {
  try {
    const {
      name,
      description = null,
      contact_email = null,
      contact_phone = null,
      objective_beneficiaries = 0,
      status = "active",
      /* Le formulaire ouvert par lien ou QR code est public. Certains
         partenaires n'en veulent pas pour leurs seances : la plateforme a
         toujours fonctionne ainsi, donc l'absence de choix vaut « autorise ». */
      emargement_actif = true,
    } = req.body;

    if (!name) {
      return res.status(400).json({ error: "Nom requis" });
    }

    const result = await avecSchema(() => pool.query(
      `
      INSERT INTO partners
      (name, description, contact_email, contact_phone, objective_beneficiaries, status, emargement_actif)
      VALUES ($1,$2,$3,$4,$5,$6,$7)
      RETURNING *
      `,
      [
        name,
        description,
        contact_email,
        contact_phone,
        objective_beneficiaries,
        status,
        emargement_actif !== false,
      ]
    ));

    const created = result.rows[0];
    logAudit(req, "CREATE", "partners", created.id, created.name, { status: created.status });
    res.status(201).json(created);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

/* ===== UPDATE PARTNER ===== */
router.put("/:id", authMiddleware, requireAdmin, requireAdminPin, async (req, res) => {
  try {
    const { id } = req.params;
    const {
      name,
      description = null,
      contact_email = null,
      contact_phone = null,
      objective_beneficiaries = 0,
      status = "active",
      emargement_actif = true,
    } = req.body;

    if (!name) {
      return res.status(400).json({ error: "Nom requis" });
    }

    const result = await avecSchema(() => pool.query(
      `
      UPDATE partners
      SET name = $1,
          description = $2,
          contact_email = $3,
          contact_phone = $4,
          objective_beneficiaries = $5,
          status = $6,
          emargement_actif = $7
      WHERE id = $8
      RETURNING *
      `,
      [
        name,
        description,
        contact_email,
        contact_phone,
        objective_beneficiaries,
        status,
        emargement_actif !== false,
        id,
      ]
    ));

    if (result.rows.length === 0) {
      return res.status(404).json({ error: "Partenaire introuvable" });
    }

    const updated = result.rows[0];
    logAudit(req, "UPDATE", "partners", updated.id, updated.name, { status: updated.status });
    res.json(updated);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

/* ===== GET PARTNER DEVICES ===== */
router.get("/:id/devices", authMiddleware, requireAdmin, async (req, res) => {
  try {
    const result = await pool.query(
      "SELECT device_id FROM partner_devices WHERE partner_id = $1",
      [req.params.id]
    );
    res.json(result.rows.map((r) => r.device_id));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

/* ===== SET PARTNER DEVICES ===== */
router.put("/:id/devices", authMiddleware, requireAdmin, requireAdminPin, async (req, res) => {
  try {
    const { device_ids = [] } = req.body;
    const { id } = req.params;

    await pool.query("DELETE FROM partner_devices WHERE partner_id = $1", [id]);

    if (device_ids.length > 0) {
      const values = device_ids
        .map((_, i) => `($1, $${i + 2})`)
        .join(", ");
      await pool.query(
        `INSERT INTO partner_devices (partner_id, device_id) VALUES ${values}`,
        [id, ...device_ids]
      );
    }

    res.json({ success: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

/* ===== DELETE PARTNER ===== */
router.delete("/:id", authMiddleware, requireAdmin, requireAdminPin, async (req, res) => {
  try {
    const { id } = req.params;
    const before = await pool.query("SELECT name FROM partners WHERE id = $1", [id]);
    const result = await pool.query(
      "DELETE FROM partners WHERE id = $1 RETURNING id",
      [id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: "Partenaire introuvable" });
    }

    logAudit(req, "DELETE", "partners", id, before.rows[0]?.name ?? null, {});
    res.json({ success: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

module.exports = router;
