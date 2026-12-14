const express = require("express");
const pool = require("../db");
const authMiddleware = require("../middleware/auth.middleware");
/* L'envoi des attestations est réservé aux administrateurs. */
const requireAdmin = require("../middleware/role.middleware");
const { logAudit } = require("../services/audit");
const { sendEmail, fournisseurRetenu } = require("../services/mail");
const { trierAdresses } = require("../services/adressesValides");
const { interpreterErreurEnvoi } = require("../services/deliverability");
const { classerParAssiduite } = require("../services/assiduite");
const { attestationPourActivite, moduleRetenu } = require("../services/attestationActivite");
const { getTemplate, renderTemplate, phraseOrganisateur, blocDetails, lienSignalement, composerEmail } = require("./emailTemplates.routes");
const { ensureAttestationsEnvoyees } = require("../migrations/attestationsEnvoyees");
const { ensureAttestationsTerminees } = require("../migrations/attestationsTerminees");

const router = express.Router();

/**
 * Attestations, personne par personne.
 *
 * L'envoi par activite sert la logistique : la seance est finie, tout le monde
 * recoit son document. Il a un defaut qu'on ne voit jamais depuis une activite,
 * parce qu'il ne s'y manifeste pas : quelqu'un qui suit deux fois la meme
 * formation — « Bureautique avancee » un vendredi, puis quinze jours plus tard
 * — recoit deux fois la meme attestation, a deux dates. Chaque activite, prise
 * seule, a raison ; c'est l'ensemble qui est faux.
 *
 * Vu par personne, la repetition saute aux yeux : ses modules sont sur un seul
 * ecran. On choisit ce qu'elle recoit, et tout part dans un seul message
 * plutot qu'en une rafale.
 *
 * Le rapprochement des fiches est celui de l'assiduite : adresse, telephone,
 * nom — avec la meme prudence sur les homonymes.
 */

/* Le perimetre de l'utilisateur, comme ailleurs : un partenaire ne voit que
   les beneficiaires de ses propres activites, un coach que les siens. */
function perimetre(req) {
  const conditions = [];
  const params = [];
  if (req.user.role === "partner") {
    conditions.push(`a.partner_id = $${params.length + 1}`);
    params.push(req.user.partner_id);
  } else if (req.user.role === "coach") {
    conditions.push(`a.coach_id = $${params.length + 1}`);
    params.push(req.user.id);
  }
  return { where: conditions.length ? `WHERE ${conditions.join(" AND ")}` : "", params };
}

/* Deux seances portant le meme intitule sont le meme module suivi deux fois.
   On compare sans casse ni accents : « Bureautique avancee » et « BUREAUTIQUE
   AVANCÉE » ne doivent pas passer pour deux formations differentes. */
const cleTitre = (t) =>
  String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "")
    .toLowerCase().replace(/\s+/g, " ").trim();

async function etatDesPersonnes(req) {
  const { where, params } = perimetre(req);
  const lignes = await pool.query(
    `SELECT p.id, p.nom, p.prenom, p.email, p.telephone, p.genre, p.structure, p.age_range,
            a.id AS activity_id, a.title AS titre,
            to_char(a.activity_date, 'YYYY-MM-DD') AS date,
            d.name AS dispositif
       FROM participants p
       JOIN activity_participants ap ON ap.participant_id = p.id
       JOIN activities a ON a.id = ap.activity_id
       LEFT JOIN devices d ON d.id = a.device_id
       ${where}
       ORDER BY p.id`,
    params
  );

  /* Ce qui est deja parti. Le couple (activite, fiche) est la cle de l'envoi :
     c'est celle qu'ecrit l'envoi par activite, et les deux vues doivent lire
     la meme chose. */
  let envoyees = { rows: [] };
  try {
    envoyees = await pool.query(
      "SELECT activity_id, participant_id, email, module, envoye_le FROM attestations_envoyees"
    );
  } catch (err) {
    if (err?.code !== "42P01") throw err;
    await ensureAttestationsEnvoyees();
  }
  const deja = new Map(
    envoyees.rows.map((r) => [`${r.activity_id}:${r.participant_id}`, r])
  );

  /* Les personnes qu'on a declarees servies. La marque est posee sur chacune
     de leurs fiches, et porte les activites connues a ce moment-la. */
  let terminees = { rows: [] };
  try {
    terminees = await pool.query(
      "SELECT participant_id, activites, marque_par_nom, marque_le FROM attestations_terminees"
    );
  } catch (err) {
    if (err?.code !== "42P01") throw err;
    await ensureAttestationsTerminees();
  }
  const marques = new Map(terminees.rows.map((r) => [r.participant_id, r]));

  const personnes = classerParAssiduite(lignes.rows).map((x) => {
    /* Combien de seances portent chaque intitule. Au-dela d'une, c'est la
       repetition que l'envoi par activite ne montrait pas. */
    const parTitre = new Map();
    for (const m of x.modules) {
      const c = cleTitre(m.titre);
      parTitre.set(c, (parTitre.get(c) || 0) + 1);
    }

    /* Les seances les plus recentes d'abord : quand un intitule revient, c'est
       la derniere que l'on propose, celle dont la date est la plus juste. */
    const vus = new Set();
    const modules = x.modules.map((m) => {
      const c = cleTitre(m.titre);
      const premiereDuTitre = !vus.has(c);
      vus.add(c);
      /* Une personne peut figurer sur une activite par plusieurs fiches. Elle
         a recu son attestation des que l'une d'elles porte la trace : ne
         regarder que la fiche d'affichage la ferait resservir. */
      const trace = (m.fiche_ids || [m.fiche_id])
        .map((id) => deja.get(`${m.id}:${id}`))
        .find(Boolean) || null;
      return {
        ...m,
        deja_envoyee: Boolean(trace),
        envoyee_le: trace?.envoye_le || null,
        envoyee_a: trace?.email || null,
        /* L'intitule reellement imprime sur le document. Il est saisi au
           moment de l'envoi et remplace le titre de la seance : l'ecran
           affichait le titre, la personne recevait l'autre, et rien ne
           montrait l'ecart. Une beneficiaire a ainsi recu son attestation de
           gestion financiere sous l'intitule « Outils digitaux &
           Communication » sans que la plateforme en laisse rien paraitre. */
        envoyee_sous: trace?.module || null,
        /* Un meme intitule suivi plusieurs fois. */
        repete: (parTitre.get(c) || 0) > 1,
        /* Proposee a l'envoi : jamais recue, et pas deja couverte par une
           seance plus recente du meme intitule. C'est ce reglage par defaut
           qui empeche le double envoi, sans interdire de le forcer. */
        suggere: !trace && premiereDuTitre,
      };
    });

    /* Toutes les adresses connues de la personne : ses fiches peuvent en
       porter plusieurs, et c'est a l'utilisateur de dire laquelle sert. */
    const adresses = [...new Set(
      lignes.rows
        .filter((l) => x.fiches.includes(l.id) && l.email)
        .map((l) => String(l.email).trim())
    )];

    /* La marque « c'est réglé », s'il y en a une sur l'une de ses fiches.
       La plus récente fait foi : deux fiches marquées à deux moments
       differents decrivent le meme parcours a deux etats, et c'est le dernier
       qui dit ce qui etait connu quand on a decide. */
    const marque = x.fiches
      .map((id) => marques.get(id))
      .filter(Boolean)
      .sort((a, b) => new Date(b.marque_le) - new Date(a.marque_le))[0] || null;

    /* Ce que la marque ne couvre pas : les formations suivies depuis. C'est la
       condition qui empeche une case cochee de faire disparaitre pour toujours
       quelqu'un qui a droit a un nouveau document. */
    const couvertes = new Set(marque?.activites || []);
    const nouveaux = marque ? modules.filter((m) => !couvertes.has(m.id)) : [];

    return {
      ...x,
      modules,
      adresses,
      modules_a_envoyer: modules.filter((m) => m.suggere).length,
      modules_recus: modules.filter((m) => m.deja_envoyee).length,
      titres_repetes: [...parTitre.values()].filter((n) => n > 1).length,
      /* Marquee, et toujours a jour : rien n'est venu s'ajouter depuis. */
      termine: Boolean(marque) && nouveaux.length === 0,
      marque_le: marque?.marque_le || null,
      marque_par: marque?.marque_par_nom || null,
      /* Marquee, mais depassee : on le dit plutot que de la faire reapparaitre
         sans explication. */
      modules_depuis_marque: nouveaux.length,
      titres_depuis_marque: nouveaux.map((m) => m.titre).slice(0, 3),
    };
  });

  return personnes;
}

/* ===== LA LISTE ===== */
router.get("/", authMiddleware, async (req, res) => {
  try {
    if (req.user.role === "viewer") return res.status(403).json({ error: "Accès refusé" });
    const personnes = await etatDesPersonnes(req);
    res.json({
      personnes: personnes.length,
      /* Une personne declaree servie n'attend plus rien : elle ne compte pas
         parmi celles a servir, meme si des modules restent sans trace
         d'envoi — c'est tout l'objet de la marque. */
      a_servir: personnes.filter(
        (p) => p.modules_a_envoyer > 0 && p.adresses.length && !p.termine
      ).length,
      sans_adresse: personnes.filter((p) => !p.adresses.length).length,
      terminees: personnes.filter((p) => p.termine).length,
      /* Marquees, puis revenues : elles ont suivi une formation depuis. */
      revenues: personnes.filter((p) => !p.termine && p.modules_depuis_marque > 0).length,
      /* Le chiffre qui justifie cet ecran : combien de personnes ont suivi
         deux fois le meme intitule. */
      avec_repetition: personnes.filter((p) => p.titres_repetes > 0).length,
      liste: personnes,
    });
  } catch (err) {
    console.error("[ATTESTATIONS PAR PERSONNE]", err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

/* ===== « C'EST REGLE POUR CETTE PERSONNE » =====
 *
 * Une decision, pas un constat : toutes les attestations ne partent pas d'ici.
 * Une remise en main propre, un document envoye depuis une autre boite, un
 * beneficiaire qui n'en veut pas — dans tous ces cas la personne restait dans
 * la liste des gens a servir, indefiniment.
 *
 * La marque porte les activites connues au moment ou elle est posee. Si la
 * personne suit une nouvelle formation ensuite, la marque ne couvre plus ce qui
 * s'ajoute et elle revient dans la liste : une case cochee ne doit pas faire
 * disparaitre pour toujours quelqu'un qui a droit a un nouveau document.
 */
/* Marquer une personne comme servie fait partie de l'envoi des
   attestations : administrateurs seulement, comme l'envoi. */
router.post("/terminer", authMiddleware, requireAdmin, async (req, res) => {
  const client = await pool.connect();
  let ouverte = false;
  try {
    if (req.user.role === "viewer") return res.status(403).json({ error: "Accès refusé" });

    const fiches = Array.isArray(req.body?.fiches)
      ? [...new Set(req.body.fiches.map(Number).filter(Number.isInteger))] : [];
    const termine = req.body?.termine !== false;
    if (!fiches.length) return res.status(400).json({ error: "Aucune fiche indiquée." });
    if (fiches.length > 200) return res.status(400).json({ error: "Trop de fiches en une fois." });

    /* Le perimetre se reverifie ici : sans ce controle, un partenaire pourrait
       marquer les beneficiaires d'un autre. Une fiche n'est retenue que si
       l'utilisateur voit au moins une de ses activites. */
    const { where, params } = perimetre(req);
    const { rows: visibles } = await client.query(
      `SELECT DISTINCT ap.participant_id
         FROM activity_participants ap
         JOIN activities a ON a.id = ap.activity_id
         ${where ? `${where} AND` : "WHERE"} ap.participant_id = ANY($${params.length + 1}::int[])`,
      [...params, fiches]
    );
    const retenues = visibles.map((r) => r.participant_id);
    if (!retenues.length) return res.status(403).json({ error: "Accès refusé" });

    await ensureAttestationsTerminees().catch(() => {});

    await client.query("BEGIN");
    ouverte = true;

    let touchees = 0;
    if (termine) {
      /* L'instantane du parcours est calcule par le serveur, pas recu : la
         page pourrait en envoyer un perime, et la marque couvrirait alors des
         formations qu'on n'a pas regardees. */
      const { rows: activites } = await client.query(
        `SELECT DISTINCT activity_id FROM activity_participants
          WHERE participant_id = ANY($1::int[])`,
        [retenues]
      );
      const ids = activites.map((r) => r.activity_id);

      /* Le jeton ne porte que l'identifiant et le role : sans cette lecture,
         la marque dirait « posee par personne » et on ne saurait pas a qui
         demander pourquoi. */
      const { rows: auteur } = await client.query(
        "SELECT full_name FROM users WHERE id = $1",
        [req.user.id]
      );

      const r = await client.query(
        `INSERT INTO attestations_terminees
           (participant_id, activites, marque_par, marque_par_nom)
         SELECT unnest($1::int[]), $2::int[], $3, $4
         ON CONFLICT (participant_id) DO UPDATE
           SET activites = EXCLUDED.activites,
               marque_par = EXCLUDED.marque_par,
               marque_par_nom = EXCLUDED.marque_par_nom,
               marque_le = NOW()`,
        [retenues, ids, req.user.id || null, auteur[0]?.full_name || null]
      );
      touchees = r.rowCount;
    } else {
      const r = await client.query(
        "DELETE FROM attestations_terminees WHERE participant_id = ANY($1::int[])",
        [retenues]
      );
      touchees = r.rowCount;
    }

    await client.query("COMMIT");
    ouverte = false;

    await logAudit(
      req, termine ? "CREATE" : "DELETE", "attestations_terminees", null,
      `${retenues.length} fiche(s)`,
      { motif: termine ? "attestations déclarées servies" : "marque retirée", fiches: retenues }
    );

    res.json({ fiches: retenues.length, lignes: touchees, termine });
  } catch (err) {
    if (ouverte) await client.query("ROLLBACK").catch(() => {});
    console.error("[ATTESTATIONS TERMINEES]", err);
    res.status(500).json({ error: "Erreur serveur" });
  } finally {
    client.release();
  }
});

/* ===== L'ENVOI =====
   Un seul message, autant de pieces jointes que de modules choisis. Recevoir
   quatre messages coup sur coup ressemble a du publipostage et finit dans les
   indesirables ; un message avec quatre documents ressemble a ce que c'est. */
router.post("/envoyer", authMiddleware, requireAdmin, async (req, res) => {
  try {

    const email = String(req.body?.email || "").trim().toLowerCase();
    const demandes = Array.isArray(req.body?.modules) ? req.body.modules : [];
    if (!email) return res.status(400).json({ error: "Adresse du destinataire requise." });
    if (!demandes.length) return res.status(400).json({ error: "Aucune attestation sélectionnée." });
    if (demandes.length > 20) {
      return res.status(400).json({ error: "Vingt attestations au maximum par message." });
    }

    if (fournisseurRetenu() === "aucun") {
      return res.status(503).json({ error: "Aucun service d'envoi configuré." });
    }

    /* On ne fait pas confiance a la liste recue : chaque couple est reverifie
       dans le perimetre de l'utilisateur. Sans ce controle, un coach pourrait
       demander l'attestation d'une activite qui ne le regarde pas. */
    const { where, params } = perimetre(req);
    const couples = demandes
      .map((m) => ({
        activity_id: Number(m.activity_id),
        participant_id: Number(m.participant_id),
        /* L'intitule ecrit sur le document. Le titre de l'activite est un
           titre de travail — « Tech Academy S4 - Outils collaboratifs (report) »
           — qui n'a rien a faire sur une piece remise a un beneficiaire. Vide,
           on garde celui de l'activite ; la borne est celle du rendu, au-dela
           duquel la police retrecit jusqu'a l'illisible. */
        module: typeof m.module === "string" ? m.module.trim() : null,
      }))
      .filter((m) => Number.isInteger(m.activity_id) && Number.isInteger(m.participant_id));
    if (!couples.length) return res.status(400).json({ error: "Sélection illisible." });

    const intitulesChoisis = new Map(
      couples.filter((c) => c.module).map((c) => [`${c.activity_id}:${c.participant_id}`, c.module])
    );

    const idx = params.length;
    const autorisees = await pool.query(
      `SELECT a.id AS activity_id, a.title, a.activity_date, a.location,
              a.device_id, a.partner_id, a.coach_id,
              p.id AS participant_id, p.nom, p.prenom,
              pa.name AS partner_name, d.name AS device_name, u.full_name AS coach_name
         FROM activity_participants ap
         JOIN activities a ON a.id = ap.activity_id
         JOIN participants p ON p.id = ap.participant_id
         LEFT JOIN partners pa ON pa.id = a.partner_id
         LEFT JOIN devices  d  ON d.id  = a.device_id
         LEFT JOIN users    u  ON u.id  = a.coach_id
         ${where}
         ${where ? "AND" : "WHERE"} (a.id, p.id) IN (
           SELECT * FROM unnest($${idx + 1}::int[], $${idx + 2}::int[])
         )`,
      [...params, couples.map((c) => c.activity_id), couples.map((c) => c.participant_id)]
    );

    if (!autorisees.rows.length) {
      return res.status(404).json({ error: "Aucune de ces inscriptions n'est accessible." });
    }

    const nomComplet =
      [autorisees.rows[0].prenom, autorisees.rows[0].nom].filter(Boolean).join(" ") || email;

    /* Renvoyer une attestation deja partie reste possible — une adresse
       corrigee le demande — mais jamais par accident. Sans « forcer », on
       refuse et on dit lesquelles, plutot que d'expedier un doublon sur un
       double clic : c'est precisement ce que cet ecran existe pour eviter. */
    const dejaParties = await pool.query(
      `SELECT activity_id, participant_id, module, email, envoye_le
         FROM attestations_envoyees
        WHERE (activity_id, participant_id) IN (
          SELECT * FROM unnest($1::int[], $2::int[])
        )`,
      [couples.map((c) => c.activity_id), couples.map((c) => c.participant_id)]
    );
    if (dejaParties.rows.length && req.body?.forcer !== true) {
      return res.status(409).json({
        error: "Certaines de ces attestations sont déjà parties.",
        deja_envoyees: dejaParties.rows.map((r) => ({
          activity_id: r.activity_id,
          participant_id: r.participant_id,
          module: r.module,
          email: r.email,
          envoye_le: r.envoye_le,
        })),
      });
    }

    /* L'adresse est controlee avant de produire quoi que ce soit : inutile de
       fabriquer quatre PDF pour un domaine qui n'existe pas. */
    const { rejetes } = await trierAdresses([{ email, nom: nomComplet }]);
    if (rejetes.length) {
      return res.status(400).json({
        error: `Cette adresse ne peut pas recevoir de courrier : ${rejetes[0].explication}.`,
        champ: "email",
      });
    }

    const pieces = [];
    const utilises = new Set();
    for (const r of autorisees.rows) {
      const activity = {
        id: r.activity_id,
        title: r.title,
        activity_date: r.activity_date,
        location: r.location,
        device_id: r.device_id,
        partner_id: r.partner_id,
        coach_id: r.coach_id,
        partner_name: r.partner_name,
        device_name: r.device_name,
        coach_name: r.coach_name,
      };
      const intitule = moduleRetenu(
        activity,
        intitulesChoisis.get(`${r.activity_id}:${r.participant_id}`) || null
      );
      const pdf = await attestationPourActivite({
        participant: { nom: r.nom, prenom: r.prenom },
        activity,
        module: intitule,
      });

      /* Deux seances du meme intitule donnent deux fichiers homonymes, que la
         messagerie afficherait l'un sur l'autre. On date le second. */
      let base = `attestation_${intitule}`
        .normalize("NFD").replace(/[̀-ͯ]/g, "")
        .replace(/[^a-z0-9]+/gi, "_").toLowerCase().replace(/_+$/, "");
      if (utilises.has(base)) {
        const jour = r.activity_date ? new Date(r.activity_date).toISOString().slice(0, 10) : "";
        base = `${base}_${jour}`;
      }
      utilises.add(base);

      pieces.push({
        activity_id: r.activity_id,
        participant_id: r.participant_id,
        intitule,
        piece: { filename: `${base}.pdf`, content: pdf, contentType: "application/pdf" },
      });
    }

    const tpl = await getTemplate("attestation");
    const liste = pieces.map((p) => p.intitule);
    const vars = {
      nom: nomComplet,
      activite: liste.join(", "),
      date: new Date().toLocaleDateString("fr-FR"),
      partenaire: autorisees.rows[0].partner_name || autorisees.rows[0].coach_name || "",
      organisateur: phraseOrganisateur(
        autorisees.rows[0].partner_name || autorisees.rows[0].coach_name),
      dispositif: autorisees.rows[0].device_name || "",
      duree: "",
    };
    vars.details = blocDetails(vars);
    vars.signalement = lienSignalement(vars);

    try {
      await sendEmail({
        toEmail: email,
        toName: nomComplet,
        subject: renderTemplate(tpl.subject, vars),
        html: composerEmail(tpl, vars),
        text:
          `Bonjour ${nomComplet},\n\n` +
          `Veuillez trouver ci-joint votre attestation de participation ` +
          `${pieces.length > 1 ? "aux formations suivantes" : "à la formation"} :\n` +
          liste.map((t) => `- ${t}`).join("\n") +
          `\n\n— ODC Sénégal`,
        attachments: pieces.map((p) => p.piece),
      });
    } catch (err) {
      console.error("[ATTESTATIONS PAR PERSONNE ENVOI]", err);
      const brut = [err?.message, err?.code, err?.response].filter(Boolean).join(" · ");
      return res.status(502).json({ success: false, ...interpreterErreurEnvoi(brut), brut: brut.slice(0, 600) });
    }

    /* Trace posee apres l'envoi, jamais avant : si l'expedition echoue, la
       personne doit rester a servir. La meme table que l'envoi par activite,
       pour que les deux vues disent la meme chose. */
    for (const p of pieces) {
      /* Sur un renvoi force, la trace est reecrite : l'adresse et la date
         doivent dire ou le document est parti la derniere fois. */
      await pool.query(
        `INSERT INTO attestations_envoyees (activity_id, participant_id, email, module)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (activity_id, participant_id)
         DO UPDATE SET email = EXCLUDED.email, module = EXCLUDED.module, envoye_le = NOW()`,
        [p.activity_id, p.participant_id, email, p.intitule]
      );
    }

    logAudit(req, "SEND", "attestations_envoyees", null, `${nomComplet} — ${email}`, {
      modules: liste,
      nombre: pieces.length,
    });

    res.json({ ok: true, destinataire: email, envoyees: pieces.length, modules: liste });
  } catch (err) {
    console.error("[ATTESTATIONS PAR PERSONNE ENVOI]", err);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

module.exports = router;
