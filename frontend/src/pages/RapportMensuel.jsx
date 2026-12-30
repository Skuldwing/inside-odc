import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { format } from "date-fns";
import { fr } from "date-fns/locale";
import { X, FileDown, Loader2 } from "lucide-react";
import api from "../api";
import { LOGO_INSIDE_ODC } from "../components/branding/logoInsideOdc.js";
import { useToast } from "../components/ui";
import { lireReserve } from "../components/Reserve";

/* Le rapport d'activités.
 *
 * Il reprenait les cartes du tableau de bord, et plusieurs mal : le tableau
 * des partenaires donnait le compte brut là où l'écran donne le compte retenu,
 * la colonne « Participants » des activités restait vide, seules cinq
 * activités y figuraient, et la répartition par genre se divisait par un
 * total qui n'était pas le sien.
 *
 * Il demande désormais son détail au serveur dans la même requête que les
 * cartes (/dashboard/summary?details=1), avec les mêmes filtres : chaque
 * section tombe sur les totaux de l'écran, et chaque tableau se referme sur
 * sa ligne de total.
 *
 * La mise en page est faite ici, page par page : chaque bloc est mesuré, puis
 * rangé dans des pages A4. Un tableau qui continue sur la page suivante y
 * reprend son en-tête, et aucune ligne n'est coupée en deux — l'ancien PDF
 * découpait une longue image à hauteur fixe, au milieu des lignes. */

/* Les paramètres de /dashboard/summary pour des filtres du tableau de bord.
   Partagés avec la page, pour que le rapport demande exactement ce qu'elle
   affiche. */
export function parametresDuTableau(filters) {
  const params = { year: filters.year };
  if (filters.date_from && filters.date_to) {
    params.from = filters.date_from;
    params.to = filters.date_to;
  } else if (filters.month) {
    params.month = filters.month;
  }
  if (filters.partner_id) params.partner_id = filters.partner_id;
  if (filters.device_id) params.device_id = filters.device_id;
  if (filters.gender) params.gender = filters.gender;
  return params;
}

/* ── Géométrie d'une page A4 à 96 ppp ── */
const PAGE_W = 794;
const PAGE_H = 1123;
const MARGE_X = 44;
const MARGE_HAUT = 36;
const PIED = 52;
const POLICE = "'Segoe UI', Arial, sans-serif";

/* ── Mise en forme des nombres et des dates ── */
const nf = (v) => Number(v || 0).toLocaleString("fr-FR");
function part(n, total) {
  if (!total) return "—";
  const p = (Number(n || 0) * 100) / total;
  return `${p.toLocaleString("fr-FR", { maximumFractionDigits: p > 0 && p < 10 ? 1 : 0 })} %`;
}
function jma(iso) {
  if (!iso) return "";
  const [y, m, d] = String(iso).slice(0, 10).split("-");
  return `${d}/${m}/${y}`;
}
function dateActivite(a) {
  if (!a.date_fin || a.date_fin === a.date) return jma(a.date);
  return a.date_fin.slice(0, 4) === a.date.slice(0, 4)
    ? `${jma(a.date).slice(0, 5)} → ${jma(a.date_fin)}`
    : `${jma(a.date)} → ${jma(a.date_fin)}`;
}
const propre = (v) => (!v || v === "Non renseigne" ? "Non renseigné" : v);
const modalite = (m) => (m === "ligne" || m === "Ligne" ? "En ligne" : "Présentiel");
const majuscule = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
const GENRES = { F: "Femmes", H: "Hommes" };

function libellesPeriode(filters, meta) {
  const custom = filters.date_from && filters.date_to;
  const titre = custom
    ? `${jma(filters.date_from)} – ${jma(filters.date_to)}`
    : filters.month
      ? majuscule(format(new Date(filters.year, Number(filters.month) - 1, 1), "MMMM yyyy", { locale: fr }))
      : `Année ${filters.year}`;
  const du = meta?.from || (custom ? filters.date_from : null);
  const au = meta?.to || (custom ? filters.date_to : null);
  return {
    titre,
    periode: du && au ? `du ${jma(du)} au ${jma(au)}` : titre,
    /* Les activités à venir ne comptent pas : sur une période qui n'est pas
       finie, les chiffres s'arrêtent à aujourd'hui. */
    arrete: meta?.arrete_au && au && meta.arrete_au < au ? jma(meta.arrete_au) : null,
  };
}

/* ── Éléments de mise en page ── */
function Titre({ children, niveau = 1 }) {
  return niveau === 1 ? (
    <div style={{ fontSize: 13, fontWeight: 700, color: "#FF7900", textTransform: "uppercase", letterSpacing: "0.08em", paddingBottom: 5, borderBottom: "2px solid #FED3AC", marginTop: 6 }}>
      {children}
    </div>
  ) : (
    <div style={{ fontSize: 12, fontWeight: 700, color: "#334155", marginTop: 2 }}>{children}</div>
  );
}

function Note({ children }) {
  return <div style={{ fontSize: 10.5, color: "#64748b", lineHeight: 1.45 }}>{children}</div>;
}

function Encadre({ children, couleur = "sky" }) {
  const c = couleur === "violet"
    ? { bg: "#faf5ff", bord: "#e9d5ff", texte: "#581c87" }
    : { bg: "#f0f9ff", bord: "#bae6fd", texte: "#0c4a6e" };
  return (
    <div style={{ background: c.bg, border: `1px solid ${c.bord}`, color: c.texte, borderRadius: 8, padding: "9px 12px", fontSize: 11, lineHeight: 1.45 }}>
      {children}
    </div>
  );
}

/* Ni chiffres tabulaires ni coupure « anywhere » dans les cellules : avec
   eux, html2canvas dessine le texte caractère par caractère sans les
   appliquer, et laisse des trous dans les nombres (« 11 /01/2026 »). */
function Cellules({ colonnes, cellules, style }) {
  return (
    <div style={{ display: "grid", gridTemplateColumns: colonnes.map((c) => c.largeur || "1fr").join(" "), ...style }}>
      {cellules.map((v, i) => (
        <div
          key={i}
          style={{ padding: "4px 6px", textAlign: colonnes[i].align || "left", minWidth: 0 }}
        >
          {v}
        </div>
      ))}
    </div>
  );
}

function Entete({ colonnes }) {
  return (
    <Cellules
      colonnes={colonnes}
      cellules={colonnes.map((c) => c.titre)}
      style={{ background: "#f1f5f9", fontSize: 9, fontWeight: 700, color: "#475569", textTransform: "uppercase", borderRadius: "6px 6px 0 0" }}
    />
  );
}

function Ligne({ colonnes, cellules, pair, total, taille = 10.5 }) {
  return (
    <Cellules
      colonnes={colonnes}
      cellules={cellules}
      style={total
        ? { fontSize: taille, fontWeight: 700, color: "#0f172a", borderTop: "2px solid #cbd5e1", background: "#fff7ed" }
        : { fontSize: taille, color: "#1e293b", background: pair ? "#f8fafc" : "#fff", borderBottom: "1px solid #eef2f7" }}
    />
  );
}

function Kpi({ label, valeur, aide, couleur }) {
  return (
    <div style={{ background: "#f8fafc", borderRadius: 10, padding: "12px 12px", borderLeft: `4px solid ${couleur}` }}>
      <div style={{ fontSize: 9.5, color: "#64748b", textTransform: "uppercase", letterSpacing: "0.06em", marginBottom: 4 }}>{label}</div>
      <div style={{ fontSize: 22, fontWeight: 700, color: "#0f172a", lineHeight: 1.1 }}>{valeur}</div>
      {aide && <div style={{ fontSize: 9.5, color: "#64748b", marginTop: 4, lineHeight: 1.35 }}>{aide}</div>}
    </div>
  );
}

function BarreGenre({ genre, total }) {
  const pF = total ? (genre.F * 100) / total : 0;
  const pH = total ? (genre.H * 100) / total : 0;
  const lignes = [
    { nom: "Femmes", n: genre.F, couleur: "#ec4899" },
    { nom: "Hommes", n: genre.H, couleur: "#3b82f6" },
    { nom: "Non renseigné", n: genre.autre, couleur: "#cbd5e1" },
  ];
  return (
    <div style={{ background: "#f8fafc", borderRadius: 10, padding: "12px 14px" }}>
      <div style={{ display: "flex", height: 16, borderRadius: 5, overflow: "hidden", background: "#e2e8f0", marginBottom: 10 }}>
        <div style={{ width: `${pF}%`, background: "#ec4899" }} />
        <div style={{ width: `${pH}%`, background: "#3b82f6" }} />
      </div>
      <div style={{ display: "flex", gap: 22, fontSize: 11.5, flexWrap: "wrap" }}>
        {lignes.map((l) => (
          <div key={l.nom} style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <span style={{ width: 9, height: 9, borderRadius: "50%", background: l.couleur, display: "inline-block" }} />
            <span>{l.nom} : <strong>{nf(l.n)}</strong> ({part(l.n, total)})</span>
          </div>
        ))}
        <div style={{ marginLeft: "auto", color: "#64748b" }}>Total : <strong>{nf(total)}</strong></div>
      </div>
    </div>
  );
}

function Couverture({ titrePeriode, periode, arrete, filtres, genereLe }) {
  return (
    <div style={{ background: "linear-gradient(135deg,#FF7900 0%,#DE6A00 100%)", padding: "30px 44px 24px", color: "#fff" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 24 }}>
        <div>
          {/* « inline-block » et non « block » : html2canvas ne dessine pas
              une image en « display: block » — le logo manquait au PDF. */}
          <div style={{ display: "inline-block", background: "#fff", borderRadius: 10, padding: "6px 14px", marginBottom: 10, lineHeight: 0 }}>
            <img src={LOGO_INSIDE_ODC} alt="Inside ODC Sénégal" style={{ height: 38, display: "inline-block", verticalAlign: "top" }} />
          </div>
          <div style={{ fontSize: 10.5, letterSpacing: "0.15em", textTransform: "uppercase", opacity: 0.85 }}>Inside ODC Sénégal</div>
          <div style={{ fontSize: 26, fontWeight: 700, marginTop: 6, lineHeight: 1.2 }}>Rapport d&apos;activités</div>
          <div style={{ fontSize: 17, fontWeight: 500, marginTop: 3, opacity: 0.92 }}>{titrePeriode}</div>
        </div>
        <div style={{ textAlign: "right", fontSize: 11, lineHeight: 1.6, opacity: 0.92 }}>
          <div>Généré le {genereLe}</div>
          <div>Période : {periode}</div>
          {arrete && <div>Données arrêtées au {arrete}</div>}
          {filtres.map((f) => <div key={f}>{f}</div>)}
        </div>
      </div>
    </div>
  );
}

/* ── Le contenu, en blocs à paginer ──
 *
 * Chaque bloc porte un type : « titre » reste avec ce qui le suit, « entete »
 * avec la première ligne de son tableau, et une « ligne » qui ouvre une page
 * y fait reprendre l'en-tête de son tableau. */
function construireBlocs(s, { role, filters }) {
  const isAdmin = role === "admin";
  const isCoach = role === "coach";
  const t = s.totals || {};
  const d = s.details || {};
  const reels = Number(t.participants_reels ?? t.participants ?? 0);
  const blocs = [];
  const ajouter = (type, rendu, extra = {}) => blocs.push({ type, rendu, espace: type === "ligne" || type === "entete" ? 0 : 10, ...extra });
  const finTableau = () => { if (blocs.length) blocs[blocs.length - 1].espace = 14; };

  const tableau = (id, colonnes, lignes, total, taille) => {
    ajouter("entete", <Entete colonnes={colonnes} />, { table: id });
    lignes.forEach((cellules, i) => ajouter("ligne", <Ligne colonnes={colonnes} cellules={cellules} pair={i % 2 === 1} taille={taille} />, { table: id }));
    if (total) ajouter("ligne", <Ligne colonnes={colonnes} cellules={total} total taille={taille} />, { table: id });
    finTableau();
  };

  /* 1. Indicateurs clés */
  const sansListe = Number(t.participants_estimated || 0) - Number(t.participants || 0);
  const kpis = [
    { label: "Bénéficiaires enregistrés", valeur: nf(t.participants), aide: "Listes nominatives, retenus aux objectifs", couleur: "#10b981" },
    { label: "Bénéficiaires estimés", valeur: nf(t.participants_estimated), aide: sansListe > 0 ? `dont ${nf(sansListe)} sur des activités sans liste` : "Enregistrés + effectifs estimés", couleur: "#14b8a6" },
    { label: "Activités", valeur: nf(t.activities), aide: "Réalisées sur la période", couleur: "#FF7900" },
    {
      label: "Heures de formation",
      valeur: `${nf(t.hours)} h`,
      aide: Number(t.activites_sans_duree) > 0
        ? `${nf(t.activites_sans_duree)} activité${t.activites_sans_duree > 1 ? "s" : ""} sans durée, comptée${t.activites_sans_duree > 1 ? "s" : ""} 0 h`
        : "Durées saisies sur les activités",
      couleur: "#6366f1",
    },
    ...(isAdmin ? [{ label: "Partenaires actifs", valeur: nf(t.partners_active), aide: "Partenaires engagés", couleur: "#0ea5e9" }] : []),
  ];
  ajouter("titre", <Titre>Indicateurs clés</Titre>);
  ajouter("bloc", (
    <div style={{ display: "grid", gridTemplateColumns: `repeat(${kpis.length}, 1fr)`, gap: 10 }}>
      {kpis.map((k) => <Kpi key={k.label} {...k} />)}
    </div>
  ));

  const enReserve = Number(t.participants_en_reserve || 0);
  const reserveCoachs = Number(t.participants_reserve_coachs || 0);
  ajouter("bloc", (
    <Encadre>
      {enReserve > 0 ? (
        <>
          <strong>{nf(enReserve)}</strong> bénéficiaire{enReserve > 1 ? "s" : ""} réalisé{enReserve > 1 ? "s" : ""} au-delà
          des objectifs des partenaires {enReserve > 1 ? "sont" : "est"} en réserve : {enReserve > 1 ? "ils ne sont pas comptés" : "il n'est pas compté"} dans
          les bénéficiaires enregistrés ({nf(t.participants)}). Les répartitions qui suivent portent sur le réalisé
          entier, soit <strong>{nf(reels)}</strong> inscriptions.
        </>
      ) : (
        <>Les répartitions qui suivent portent sur les <strong>{nf(reels)}</strong> inscriptions des listes nominatives de la période.</>
      )}
      {reserveCoachs > 0 && (
        <> En outre, <strong>{nf(reserveCoachs)}</strong> participation{reserveCoachs > 1 ? "s" : ""} réalisée{reserveCoachs > 1 ? "s" : ""} par des
          coachs au-delà de leur objectif ne {reserveCoachs > 1 ? "sont comptées" : "est comptée"} nulle part.</>
      )}
    </Encadre>
  ));

  /* 2. Le chemin des chiffres (administrateurs) */
  const r = s.rapprochement;
  if (isAdmin && r) {
    ajouter("titre", <Titre>D&apos;où viennent ces chiffres</Titre>);
    /* Le signe tient à l'étape, pas à la valeur : une soustraction nulle
       s'écrivait « + 0 ». */
    const etapes = [
      ["Inscriptions sur toutes les listes, toutes dates, réserve comprise", r.inscriptions_toutes_periodes, "="],
      ...(r.rejetees != null ? [["Activités rejetées, en attente de correction et de validation", r.rejetees, "−"]] : []),
      ["Activités en dehors de la période", r.hors_periode, "−"],
      ["Activités à venir, pas encore réalisées", r.a_venir, "−"],
      ["Inscriptions de la période", r.inscriptions_periode, "="],
      ["Au-delà de l'objectif des partenaires (réserve)", r.reserve_partenaires, "−"],
      ["Au-delà de l'objectif des coachs (réserve)", r.reserve_coachs, "−"],
      ["Bénéficiaires enregistrés — liste nominative", r.enregistres, "="],
      ["Effectifs estimés des activités sans liste", r.sans_liste, "+"],
      ["Bénéficiaires estimés — enregistrés + effectifs estimés", r.estimes, "="],
    ];
    const cols = [{ titre: "Étape", largeur: "1fr" }, { titre: "Nombre", largeur: "110px", align: "right" }];
    ajouter("entete", <Entete colonnes={cols} />, { table: "rapprochement" });
    etapes.forEach(([lib, v, signe], i) => ajouter("ligne", signe === "="
      ? <Ligne colonnes={cols} cellules={[lib, nf(v)]} total />
      : <Ligne colonnes={cols} cellules={[`${signe} ${lib}`, Number(v) ? `${signe}${nf(Math.abs(v))}` : "0"]} pair={i % 2 === 1} />, { table: "rapprochement" }));
    finTableau();
  }

  /* 3. Profil des bénéficiaires */
  const profil = d.profil || { genre: { F: 0, H: 0, autre: 0 }, ages: [], statuts: [] };
  ajouter("titre", <Titre>Profil des bénéficiaires</Titre>);
  if (!reels) ajouter("bloc", <Note>Aucune inscription sur une liste nominative pour cette période.</Note>);
  else ajouter("bloc", <BarreGenre genre={profil.genre} total={reels} />);
  const colsProfil = (premier) => [
    { titre: premier, largeur: "1fr" },
    { titre: "Femmes", largeur: "70px", align: "right" },
    { titre: "Hommes", largeur: "70px", align: "right" },
    { titre: "Non rens.", largeur: "70px", align: "right" },
    { titre: "Total", largeur: "70px", align: "right" },
    { titre: "Part", largeur: "62px", align: "right" },
  ];
  const tableProfil = (id, titre, premier, lignes) => {
    if (!lignes.length) return;
    ajouter("titre", <Titre niveau={2}>{titre}</Titre>);
    const somme = (k) => lignes.reduce((a, x) => a + x[k], 0);
    tableau(id, colsProfil(premier),
      lignes.map((x) => [x.libelle, nf(x.F), nf(x.H), nf(x.autre), nf(x.total), part(x.total, reels)]),
      ["Total", nf(somme("F")), nf(somme("H")), nf(somme("autre")), nf(somme("total")), part(somme("total"), reels)]);
  };
  tableProfil("ages", "Par tranche d'âge", "Tranche d'âge", profil.ages);
  tableProfil("statuts", "Par statut", "Statut", profil.statuts);

  /* 4. Évolution mensuelle */
  const mois = s.trends || [];
  if (mois.length > 1) {
    ajouter("titre", <Titre>Évolution mensuelle</Titre>);
    const cols = [
      { titre: "Mois", largeur: "1fr" },
      { titre: "Activités", largeur: "90px", align: "right" },
      { titre: "Bénéficiaires", largeur: "100px", align: "right" },
      { titre: "Estimés", largeur: "90px", align: "right" },
      { titre: "Heures", largeur: "80px", align: "right" },
    ];
    const somme = (k) => mois.reduce((a, x) => a + Number(x[k] || 0), 0);
    tableau("mois", cols,
      mois.map((m) => {
        const [y, mm] = m.month.split("-").map(Number);
        return [majuscule(format(new Date(y, mm - 1, 1), "MMMM yyyy", { locale: fr })), nf(m.activities), nf(m.beneficiaries), nf(m.estimated ?? m.beneficiaries), `${nf(m.hours)} h`];
      }),
      ["Total", nf(somme("activities")), nf(somme("beneficiaries")), nf(somme("estimated")), `${nf(somme("hours"))} h`]);
  }

  /* 5. Modalités, dispositifs, partenaires, lieux */
  const colsRepartition = (premier) => [
    { titre: premier, largeur: "1fr" },
    { titre: "Activités", largeur: "80px", align: "right" },
    { titre: "Bénéficiaires", largeur: "96px", align: "right" },
    { titre: "Heures", largeur: "76px", align: "right" },
    { titre: "Part", largeur: "66px", align: "right" },
  ];
  const repartition = (id, titre, premier, lignes) => {
    if (!lignes.length) return;
    ajouter("titre", <Titre>{titre}</Titre>);
    const somme = (k) => lignes.reduce((a, x) => a + Number(x[k] || 0), 0);
    tableau(id, colsRepartition(premier),
      lignes.map((x) => [x.nom, nf(x.activites), nf(x.value), `${nf(x.heures)} h`, part(x.value, reels)]),
      ["Total", nf(somme("activites")), nf(somme("value")), `${nf(somme("heures"))} h`, part(somme("value"), reels)]);
  };
  repartition("modes", "Par modalité", "Modalité",
    (s.beneficiariesByMode || []).map((m) => ({ nom: modalite(m.name), activites: m.activities_count, value: m.value, heures: m.heures })));
  repartition("dispositifs", isCoach ? "Par dispositif" : "Par dispositif ou coach", "Dispositif",
    (s.beneficiariesByDevice || []).map((x) => ({ nom: propre(x.name), activites: x.activites, value: x.value, heures: x.heures })));

  if (!isCoach) {
    const partenaires = (s.beneficiariesByPartner || [])
      .filter((p) => Number(p.value) > 0 || Number(p.objective) > 0)
      .sort((a, b) => Number(b.value) - Number(a.value) || a.name.localeCompare(b.name, "fr"));
    const sp = d.sans_partenaire;
    if (partenaires.length || sp) {
      ajouter("titre", <Titre>Par partenaire</Titre>);
      ajouter("bloc", (
        <Note>
          Réalisé : inscriptions de la période. Retenu : la part comptée dans l&apos;objectif du partenaire — le
          reste attend en réserve sur sa fiche, jusqu&apos;à ce qu&apos;un administrateur l&apos;active. Sans objectif,
          tout le réalisé est retenu.
        </Note>
      ));
      const cols = [
        { titre: "Partenaire", largeur: "1fr" },
        { titre: "Activités", largeur: "70px", align: "right" },
        { titre: "Réalisé", largeur: "66px", align: "right" },
        { titre: "Retenu", largeur: "66px", align: "right" },
        { titre: "Objectif", largeur: "68px", align: "right" },
        { titre: "Atteint", largeur: "62px", align: "right" },
        { titre: "Réserve", largeur: "66px", align: "right" },
      ];
      const lignes = partenaires.map((p) => {
        const res = lireReserve(p.reserve, { objectif: p.objective, realise: p.value });
        return { p, res };
      });
      const somme = (f) => lignes.reduce((a, x) => a + f(x), 0);
      tableau("partenaires", cols,
        [
          ...lignes.map(({ p, res }) => [
            p.name,
            nf(p.activites),
            nf(p.value),
            nf(res.retenu),
            res.objectif > 0 ? nf(res.objectif) : "—",
            res.objectif > 0 ? `${res.pourcentage} %` : "—",
            res.reserve_disponible > 0 ? nf(res.reserve_disponible) : "—",
          ]),
          ...(sp ? [["Sans partenaire", nf(sp.activites), nf(sp.value), nf(sp.value), "—", "—", "—"]] : []),
        ],
        [
          "Total",
          nf(somme(({ p }) => Number(p.activites || 0)) + (sp?.activites || 0)),
          nf(somme(({ p }) => Number(p.value || 0)) + (sp?.value || 0)),
          nf(somme(({ res }) => res.retenu) + (sp?.value || 0)),
          nf(somme(({ res }) => res.objectif)),
          "",
          nf(somme(({ res }) => res.reserve_disponible)),
        ]);
    }
  }

  repartition("lieux", "Par lieu", "Lieu",
    (d.lieux || []).map((l) => ({ nom: l.name, activites: l.activites, value: l.value, heures: l.heures })));

  /* 6. Liste des activités */
  const activites = d.activites || [];
  if (activites.length || d.activites_coachs) {
    ajouter("titre", <Titre>Liste des activités</Titre>);
    ajouter("bloc", (
      <Note>
        {nf(Number(t.activities || 0))} activité{Number(t.activities) > 1 ? "s" : ""} réalisée{Number(t.activities) > 1 ? "s" : ""} sur la période, par date.
        « Bénéf. » : inscriptions de la liste nominative, réserve des coachs retirée. Une activité sans liste
        porte son effectif estimé (« est. »), qui n&apos;entre que dans les bénéficiaires estimés.
      </Note>
    ));
    const cols = [
      { titre: "Date", largeur: "70px" },
      { titre: "Activité", largeur: "1fr" },
      ...(isCoach ? [] : [{ titre: "Partenaire", largeur: "96px" }]),
      { titre: "Dispositif", largeur: "88px" },
      { titre: "Mode", largeur: "64px" },
      { titre: "Lieu", largeur: "76px" },
      { titre: "Durée", largeur: "46px", align: "right" },
      { titre: "Bénéf.", largeur: "50px", align: "right" },
    ];
    const benef = (a) => (Number(a.estimes) > Number(a.beneficiaires)
      ? <>{nf(a.beneficiaires)}<div style={{ fontSize: 9, color: "#0f766e" }}>est. {nf(a.estimes)}</div></>
      : nf(a.beneficiaires));
    const lignes = activites.map((a) => [
      dateActivite(a),
      a.title,
      ...(isCoach ? [] : [propre(a.partner_name)]),
      propre(a.device_name),
      modalite(a.mode),
      a.location || "—",
      a.duration_hours ? `${nf(a.duration_hours)} h` : "—",
      benef(a),
    ]);
    const ac = d.activites_coachs;
    if (ac) {
      lignes.push([
        "—",
        `Activités de vos coachs (${nf(ac.activites)}) — détail non communiqué`,
        ...(isCoach ? [] : [""]),
        "", "", "",
        ac.heures ? `${nf(ac.heures)} h` : "—",
        benef({ beneficiaires: ac.beneficiaires, estimes: ac.estimes }),
      ]);
    }
    const sommeB = activites.reduce((x, a) => x + Number(a.beneficiaires || 0), 0) + (ac?.beneficiaires || 0);
    const sommeE = activites.reduce((x, a) => x + Number(a.estimes || 0), 0) + (ac?.estimes || 0);
    const sommeH = activites.reduce((x, a) => x + Number(a.duration_hours || 0), 0) + (ac?.heures || 0);
    tableau("activites", cols, lignes, [
      "Total",
      `${nf(activites.length + (ac?.activites || 0))} activités`,
      ...(isCoach ? [] : [""]),
      "", "", "",
      `${nf(sommeH)} h`,
      sommeE > sommeB ? <>{nf(sommeB)}<div style={{ fontSize: 9, color: "#0f766e" }}>est. {nf(sommeE)}</div></> : nf(sommeB),
    ], 10);
  }

  /* 7. Qualité des données et alertes */
  const dq = s.dataQuality || {};
  const qualite = [
    ["Participants sans email ni téléphone", dq.participants_missing_contact, dq.participants_total, dq.missing_contact_pct],
    ["Participants sans genre", dq.participants_missing_gender, dq.participants_total, dq.missing_gender_pct],
    ...(!isCoach ? [
      ["Activités sans dispositif", dq.activities_missing_device, dq.activities_total, dq.activities_missing_device_pct],
      ["Activités sans partenaire", dq.activities_missing_partner, dq.activities_total, dq.activities_missing_partner_pct],
    ] : []),
    ["Activités sans durée (comptées 0 h)", t.activites_sans_duree, t.activities, t.activities ? Math.round((Number(t.activites_sans_duree || 0) * 100) / t.activities) : 0],
  ];
  ajouter("titre", <Titre>Qualité des données</Titre>);
  const colsQ = [
    { titre: "Point de contrôle", largeur: "1fr" },
    { titre: "Nombre", largeur: "90px", align: "right" },
    { titre: "Sur", largeur: "90px", align: "right" },
    { titre: "Part", largeur: "70px", align: "right" },
  ];
  tableau("qualite", colsQ, qualite.map(([lib, n, sur, pct]) => [
    lib,
    n == null ? "—" : nf(n),
    sur == null ? "—" : nf(sur),
    <span key="p" style={{ fontWeight: 600, color: pct > 30 ? "#dc2626" : pct > 10 ? "#c2410c" : "#047857" }}>{nf(pct)} %</span>,
  ]));

  if (!isCoach) {
    const alertes = s.alerts || {};
    const ap = alertes.partners || [];
    const ad = alertes.devices || [];
    ajouter("titre", <Titre>Alertes</Titre>);
    if (!ap.length && !ad.length) {
      ajouter("bloc", <Note>Aucune alerte active.</Note>);
    } else {
      const cols = [{ titre: "Alerte", largeur: "1fr" }, { titre: "Détail", largeur: "220px" }];
      tableau("alertes", cols, [
        ...ap.map((p) => [p.name, `${p.percent} % de l'objectif (${nf(p.value)} / ${nf(p.objective)})`]),
        ...ad.map((x) => [x.name, x.last_activity ? `Dernière activité le ${jma(x.last_activity)}` : "Aucune activité"]),
      ]);
    }
  }

  /* Le filtre de genre change tout le rapport : il est dit sur la couverture,
     et rappelé ici pour qui lit une page isolée. */
  if (filters.gender) {
    ajouter("bloc", <Note>Rapport limité aux {GENRES[filters.gender] || filters.gender}.</Note>);
  }
  return blocs;
}

/* Range les blocs mesurés dans des pages. */
function paginer(blocs, hauteurs, hauteurCouverture) {
  const capacite = (n) => PAGE_H - MARGE_HAUT - PIED - (n === 0 ? hauteurCouverture : 0);
  const enteteDe = {};
  blocs.forEach((b, i) => { if (b.type === "entete" && enteteDe[b.table] == null) enteteDe[b.table] = i; });
  const pages = [[]];
  let utilise = 0;
  for (let i = 0; i < blocs.length; i++) {
    const b = blocs[i];
    const h = hauteurs[i] || 0;
    let besoin = h;
    /* Un titre ne finit pas une page, un en-tête non plus. */
    if (b.type === "titre" || b.type === "entete") {
      besoin += hauteurs[i + 1] || 0;
      if (b.type === "titre" && blocs[i + 1]?.type === "entete") besoin += hauteurs[i + 2] || 0;
    }
    const page = pages[pages.length - 1];
    if (page.length && utilise + besoin > capacite(pages.length - 1)) {
      pages.push([]);
      utilise = 0;
      if (b.type === "ligne" && enteteDe[b.table] != null) {
        pages[pages.length - 1].push({ index: enteteDe[b.table], repris: true });
        utilise += hauteurs[enteteDe[b.table]] || 0;
      }
    }
    pages[pages.length - 1].push({ index: i });
    utilise += h;
  }
  return pages;
}

/* « flow-root » : la marge d'un enfant reste dans le bloc. Sans lui, la marge
   haute d'un titre débordait du bloc mesuré, et la page de quelques pixels. */
function Bloc({ bloc, children }) {
  return <div style={{ display: "flow-root", paddingBottom: bloc.espace }}>{children}</div>;
}

/* ── La fenêtre ── */
export default function RapportMensuelModal({ filters, partners, devices, role, onClose }) {
  const toast = useToast();
  const [donnees, setDonnees] = useState(null);
  const [erreur, setErreur] = useState("");
  const [pages, setPages] = useState(null);
  const [generation, setGeneration] = useState(null);
  const mesureRef = useRef(null);
  const couvertureRef = useRef(null);
  const pagesRef = useRef([]);

  /* Les mêmes paramètres que les cartes, plus le détail. */
  useEffect(() => {
    let actif = true;
    api.get("/dashboard/summary", { params: { ...parametresDuTableau(filters), details: 1 } })
      .then((res) => { if (actif) setDonnees(res.data); })
      .catch((err) => { if (actif) setErreur(err?.response?.data?.error || "Le rapport n'a pas pu être préparé."); });
    return () => { actif = false; };
  }, [filters]);

  const textes = useMemo(() => {
    const per = libellesPeriode(filters, donnees?.meta);
    const nomDe = (liste, id) => (id ? liste.find((x) => String(x.id) === String(id))?.name : null);
    const filtres = [
      nomDe(partners, filters.partner_id) && `Partenaire : ${nomDe(partners, filters.partner_id)}`,
      nomDe(devices, filters.device_id) && `Dispositif : ${nomDe(devices, filters.device_id)}`,
      filters.gender && `Genre : ${GENRES[filters.gender] || filters.gender}`,
    ].filter(Boolean);
    return { ...per, filtres, genereLe: format(new Date(), "dd MMMM yyyy 'à' HH:mm", { locale: fr }) };
  }, [filters, donnees, partners, devices]);

  const blocs = useMemo(
    () => (donnees ? construireBlocs(donnees, { role, filters }) : []),
    [donnees, role, filters]
  );

  /* Mesurer chaque bloc à sa largeur réelle, une fois les polices prêtes. */
  useLayoutEffect(() => {
    if (!blocs.length || !mesureRef.current) return undefined;
    let actif = true;
    const mesurer = () => {
      if (!actif || !mesureRef.current) return;
      const hauteurs = [...mesureRef.current.children].map((el) => el.getBoundingClientRect().height);
      const hCouv = couvertureRef.current?.getBoundingClientRect().height || 0;
      setPages(paginer(blocs, hauteurs, hCouv));
    };
    mesurer();
    document.fonts?.ready?.then(mesurer);
    return () => { actif = false; };
  }, [blocs]);

  const telecharger = async () => {
    const elements = pagesRef.current.filter(Boolean);
    if (!elements.length) return;
    setGeneration({ page: 0, total: elements.length });
    try {
      const [{ default: html2canvas }, { default: jsPDF }] = await Promise.all([
        import("html2canvas"),
        import("jspdf"),
      ]);
      const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4", compress: true });
      const largeur = pdf.internal.pageSize.getWidth();
      const hauteur = pdf.internal.pageSize.getHeight();
      for (let i = 0; i < elements.length; i++) {
        setGeneration({ page: i + 1, total: elements.length });
        const el = elements[i];
        /* Seule la page est recopiée : le tableau de bord derrière la fenêtre
           (carte, graphiques) ne ralentit plus chaque capture. */
        const canvas = await html2canvas(el, {
          scale: 2,
          backgroundColor: "#ffffff",
          useCORS: true,
          logging: false,
          ignoreElements: (n) =>
            n !== el && !n.contains(el) && !el.contains(n) && !document.head.contains(n),
        });
        if (i > 0) pdf.addPage();
        pdf.addImage(canvas.toDataURL("image/jpeg", 0.92), "JPEG", 0, 0, largeur, hauteur);
      }
      const etiquette = filters.date_from && filters.date_to
        ? `${filters.date_from}_${filters.date_to}`
        : filters.month
          ? `${filters.year}-${String(filters.month).padStart(2, "0")}`
          : String(filters.year);
      pdf.save(`rapport-odc-${etiquette}.pdf`);
    } catch (err) {
      console.error("Erreur PDF:", err);
      toast.error("La génération du PDF a échoué.");
    } finally {
      setGeneration(null);
    }
  };

  const largeurContenu = PAGE_W - 2 * MARGE_X;
  const prete = Boolean(pages);

  return createPortal(
    <div className="fixed inset-0 z-50 bg-black/60 flex items-start justify-center overflow-y-auto py-6 px-4">
      <div className="w-full" style={{ maxWidth: PAGE_W }}>
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <p className="text-white font-medium text-sm">
            {prete
              ? `Aperçu du rapport — ${pages.length} page${pages.length > 1 ? "s" : ""}, telles qu'elles seront dans le PDF`
              : "Préparation du rapport…"}
          </p>
          <div className="flex items-center gap-2">
            <button
              onClick={telecharger}
              disabled={!prete || Boolean(generation)}
              className="inline-flex items-center gap-2 rounded-xl bg-orange-500 px-4 py-2 text-sm font-medium text-white hover:bg-orange-600 disabled:opacity-60 transition-colors"
            >
              {generation ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileDown className="w-4 h-4" />}
              {generation ? `Page ${generation.page} / ${generation.total}…` : "Télécharger le PDF"}
            </button>
            <button
              onClick={onClose}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/30 bg-white/10 px-3 py-2 text-sm text-white hover:bg-white/20 transition-colors"
            >
              <X className="w-4 h-4" />
              Fermer
            </button>
          </div>
        </div>

        {erreur && (
          <div className="rounded-xl bg-white p-6 text-sm text-rose-700">{erreur}</div>
        )}
        {!erreur && !prete && (
          <div className="flex items-center gap-2 rounded-xl bg-white p-6 text-sm text-slate-600">
            <Loader2 className="h-4 w-4 animate-spin" /> Calcul des chiffres de la période…
          </div>
        )}

        {/* Les blocs à mesurer, hors de la vue, à la largeur du contenu. */}
        {donnees && (
          <div aria-hidden="true" style={{ position: "absolute", left: -10000, top: 0, visibility: "hidden" }}>
            <div style={{ width: PAGE_W, fontFamily: POLICE }} ref={couvertureRef}>
              <Couverture {...textes} titrePeriode={textes.titre} />
            </div>
            <div ref={mesureRef} style={{ width: largeurContenu, fontFamily: POLICE, color: "#1e293b" }}>
              {blocs.map((b, i) => <Bloc key={i} bloc={b}>{b.rendu}</Bloc>)}
            </div>
          </div>
        )}

        {prete && (
          <div className="overflow-x-auto">
            <div className="space-y-4" style={{ width: PAGE_W }}>
              {pages.map((items, n) => (
                <div
                  key={n}
                  ref={(el) => { pagesRef.current[n] = el; }}
                  className="shadow-2xl"
                  style={{ width: PAGE_W, height: PAGE_H, position: "relative", background: "#fff", overflow: "hidden", fontFamily: POLICE, color: "#1e293b" }}
                >
                  {n === 0 && <Couverture {...textes} titrePeriode={textes.titre} />}
                  <div style={{ padding: `${MARGE_HAUT}px ${MARGE_X}px 0` }}>
                    {items.map((it) => (
                      <Bloc key={`${it.index}-${it.repris ? "r" : ""}`} bloc={blocs[it.index]}>
                        {blocs[it.index].rendu}
                      </Bloc>
                    ))}
                  </div>
                  <div style={{ position: "absolute", left: MARGE_X, right: MARGE_X, bottom: 18, borderTop: "1px solid #e2e8f0", paddingTop: 7, display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 9.5, color: "#94a3b8" }}>
                    <span>Inside ODC Sénégal · Rapport d&apos;activités · {textes.periode}</span>
                    <span>Page {n + 1} / {pages.length}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}
