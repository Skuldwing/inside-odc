const crypto = require("crypto");
const path = require("path");
const PDFDocument = require("pdfkit");
const { IDENTITE } = require("../config/identite");

/**
 * L'autorisation de droit à l'image de l'Orange Digital Center.
 *
 * Adaptée de la lettre d'autorisation du COJOJ Dakar 2026 (version « pour
 * majeur »), resserrée sur ce dont l'ODC a besoin :
 *
 *   — le bénéficiaire est l'ODC (porté par la Sonatel), et non un comité
 *     olympique et « tout tiers autorisé » ;
 *   — l'usage est la communication sur les activités de l'ODC, sans
 *     exploitation commerciale de l'image (pas de produits dérivés) ;
 *   — la durée est de cinq ans, et non « toute la durée de protection » ;
 *   — les données recueillies se limitent à la preuve de l'autorisation :
 *     ni « données sensibles », ni transferts sans limite ;
 *   — le retrait pour l'avenir est prévu, et l'adresse pour l'exercer est
 *     donnée ;
 *   — un mineur ne signe pas seul : son représentant légal signe pour lui.
 *
 * Le texte est versionné. Chaque autorisation garde la version qu'elle a
 * signée, et son PDF est produit une fois pour toutes, à la signature.
 *
 * À faire valider par le service juridique de la Sonatel avant usage : ce
 * texte est une adaptation raisonnée, pas un avis juridique.
 */

const TEXTE_VERSION = "2026-12-v1";
const BENEFICIAIRE = "l’Orange Digital Center Sénégal, porté par la Sonatel";
const BENEFICIAIRE_COURT = "l’ODC";
const DUREE_ANS = 5;
/* L'adresse où exercer ses droits. Par défaut, le contact déclaré par la
   plateforme (mentions légales) ; à remplacer, sans toucher au code, par la
   variable DROIT_IMAGE_CONTACT. */
const CONTACT_DONNEES = String(process.env.DROIT_IMAGE_CONTACT || IDENTITE.contact).trim();

const LIENS_REPRESENTANT = ["Mère", "Père", "Tuteur ou tutrice légal(e)"];

/* L'intitulé d'une autorisation générique, qui ne nomme pas d'événement. */
const EVENEMENT_GENERIQUE = "Activités et événements de l’Orange Digital Center";

function texte(v, max = 200) {
  return String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

/* « Diallo » → « DIALLO », « aïssatou » → « Aïssatou ». */
function nomPropre(v) {
  return texte(v, 80).toUpperCase();
}
function prenomPropre(v) {
  return texte(v, 80)
    .toLowerCase()
    .replace(/(^|[\s'’-])(\p{L})/gu, (m, sep, l) => sep + l.toUpperCase());
}

function listeFrancaise(elements) {
  const e = elements.filter(Boolean);
  if (e.length <= 1) return e.join("");
  return `${e.slice(0, -1).join(", ")} et ${e[e.length - 1]}`;
}

function dateLongue(d) {
  if (!d) return "";
  const x = d instanceof Date ? d : new Date(`${String(d).slice(0, 10)}T12:00:00Z`);
  if (Number.isNaN(x.getTime())) return "";
  return x.toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Dakar" });
}

function heureDakar(d) {
  return d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Dakar" });
}

/**
 * Le texte de l'autorisation, en blocs : c'est le même texte que la personne
 * lit avant de signer et celui du PDF.
 *
 * @returns {Array<{ type: "intertitre"|"paragraphe"|"puce", texte: string }>}
 */
function texteAutorisation(d) {
  const majeur = d.majeur !== false;
  const personne = `${prenomPropre(d.prenom) || "[prénom]"} ${nomPropre(d.nom) || "[NOM]"}`;
  const representant = `${prenomPropre(d.representant_prenom) || "[prénom]"} ${nomPropre(d.representant_nom) || "[NOM]"}`;
  const lien = texte(d.representant_lien, 40).toLowerCase() || "représentant(e) légal(e)";
  const medias = listeFrancaise([
    d.autorise_photo && "des photographies",
    d.autorise_video && "des vidéos",
    d.autorise_voix && "des enregistrements de la voix",
  ]) || "[aucun support choisi]";
  /* « des photographies sur lesquelles », mais « des enregistrements sur
     lesquels » : le masculin l'emporte dès qu'il y en a un. */
  const lesquels = d.autorise_voix ? "lesquels" : "lesquelles";
  const sujet = majeur ? "mon image" : "l’image de mon enfant";
  const sujetVoix = majeur ? "mon image et/ou ma voix" : "l’image et/ou la voix de mon enfant";
  const generique = d.generique === true;
  const evenement = texte(d.evenement, 200) || "[événement]";
  const quand = d.evenement_date ? `, le ${dateLongue(d.evenement_date)}` : "";
  /* Générique : aucun événement nommé ; les cinq ans courent de la
     signature, et non d'une date d'événement. */
  const prises = generique
    ? `Les photographies, vidéos et/ou enregistrements réalisés lors des activités et événements organisés par ou avec ${BENEFICIAIRE_COURT} pendant la durée de la présente autorisation`
    : `Les photographies, vidéos et/ou enregistrements réalisés lors de l’événement « ${evenement} »${quand}, organisé par ou avec ${BENEFICIAIRE_COURT},`;
  const depart = generique ? "la date de signature" : "la date de l’événement";
  const partenaires = generique ? "les partenaires de ses activités" : "les partenaires de l’événement";

  const blocs = [];
  blocs.push({
    type: "paragraphe",
    texte: majeur
      ? `Je soussigné(e) ${personne}, autorise par la présente ${BENEFICIAIRE} (ci-après « ${BENEFICIAIRE_COURT} »), ainsi que les entités du groupe Orange et ${partenaires} agissant pour le compte de ${BENEFICIAIRE_COURT} :`
      : `Je soussigné(e) ${representant}, agissant en qualité de ${lien} et de représentant(e) légal(e) de l’enfant mineur(e) ${personne}, autorise par la présente ${BENEFICIAIRE} (ci-après « ${BENEFICIAIRE_COURT} »), ainsi que les entités du groupe Orange et ${partenaires} agissant pour le compte de ${BENEFICIAIRE_COURT} :`,
  });
  blocs.push({
    type: "puce",
    texte: majeur
      ? `à réaliser ${medias} sur ${lesquels} j’apparais ou j’interviens ;`
      : `à réaliser ${medias} sur ${lesquels} mon enfant apparaît ou intervient ;`,
  });
  blocs.push({ type: "puce", texte: `et à utiliser ${sujetVoix} dans les conditions suivantes.` });

  blocs.push({ type: "intertitre", texte: "Objet de l’utilisation" });
  blocs.push({
    type: "paragraphe",
    texte: `${prises} pourront être utilisés pour présenter, promouvoir et rendre compte des activités et des programmes de ${BENEFICIAIRE_COURT} (formations, accompagnement, événements), à l’exclusion de toute exploitation commerciale de ${sujet} en tant que telle (ci-après les « Fins autorisées »).`,
  });

  blocs.push({ type: "intertitre", texte: "Durée et droits accordés" });
  blocs.push({
    type: "paragraphe",
    texte: `J’accorde ces droits à titre gratuit, pour une durée de ${DUREE_ANS === 5 ? "cinq (5)" : DUREE_ANS} ans à compter de ${depart} : reproduire, diffuser, adapter (recadrage, montage, sous-titrage) et exploiter ces photographies, vidéos et/ou enregistrements aux Fins autorisées, au Sénégal et à l’étranger. Les contenus publiés pendant cette période peuvent demeurer accessibles dans les publications et archives existantes au-delà de ce terme, sans nouvelle diffusion.`,
  });

  blocs.push({ type: "intertitre", texte: "Moyens de diffusion" });
  blocs.push({
    type: "paragraphe",
    texte: `${majeur ? "Mon image et/ou ma voix pourront" : "L’image et/ou la voix de mon enfant pourront"} être diffusées notamment sur : les sites internet et les réseaux sociaux de ${BENEFICIAIRE_COURT}, de la Sonatel et du groupe Orange ; les supports de communication imprimés ou numériques (affiches, brochures, rapports d’activité, présentations) ; la presse, la télévision et la radio, dans le cadre de reportages ou de communiqués consacrés aux activités de ${BENEFICIAIRE_COURT} ; les supports de communication interne.`,
  });

  blocs.push({ type: "intertitre", texte: "Respect de l’image et de la personne" });
  blocs.push({
    type: "paragraphe",
    texte: `L’utilisation de ${sujetVoix} ne devra pas porter atteinte à ${majeur ? "ma dignité, mon honneur ou ma réputation" : "sa dignité, son honneur ou sa réputation"}. Aucune modification ne pourra en dénaturer la représentation, ni ${majeur ? "m’associer" : "l’associer"} à un propos, une cause ou un produit sans consentement.`,
  });

  blocs.push({ type: "intertitre", texte: "Protection des données à caractère personnel" });
  blocs.push({
    type: "paragraphe",
    texte: `Les informations recueillies dans cette autorisation (identité, coordonnées, signature) servent uniquement à l’établir et à en conserver la preuve. Elles sont conservées pendant la durée de l’autorisation, puis supprimées, conformément à la loi n° 2008-12 du 25 janvier 2008 sur la protection des données à caractère personnel. Elles ne sont ni vendues ni cédées.`,
  });
  blocs.push({
    type: "paragraphe",
    texte: `${majeur ? "Je peux" : "Je peux, pour mon enfant,"} à tout moment demander l’accès à ces données, leur rectification ou leur suppression, et retirer la présente autorisation pour les utilisations futures, en écrivant à ${CONTACT_DONNEES}. Le retrait ne remet pas en cause les utilisations faites avant la demande.`,
  });
  /* Espaces insécables dans les guillemets : « l’ODC » ne se coupe pas en
     fin de ligne. */
  return blocs.map((b) => ({ ...b, texte: b.texte.replace(/« /g, "«\u00a0").replace(/ »/g, "\u00a0»") }));
}

/* ===== La signature : une image PNG raisonnable, rien d'autre ===== */

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function signatureValide(dataUrl) {
  const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || "").trim());
  if (!m) return null;
  const octets = Buffer.from(m[1], "base64");
  if (octets.length < 200 || octets.length > 250 * 1024) return null;
  if (!octets.subarray(0, 8).equals(PNG)) return null;
  const largeur = octets.readUInt32BE(16);
  const hauteur = octets.readUInt32BE(20);
  if (!largeur || !hauteur || largeur > 2400 || hauteur > 1200) return null;
  return octets;
}

function nouvelleReference() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const octets = crypto.randomBytes(7);
  let code = "";
  for (const o of octets) code += alphabet[o % alphabet.length];
  return `DI-${new Date().getUTCFullYear()}-${code}`;
}

function nouveauJeton() {
  return crypto.randomBytes(24).toString("hex");
}

/* ===== Le PDF ===== */

const LOGO = path.join(__dirname, "..", "assets", "attestation", "logo-odc.png");
const ORANGE = "#FF7900";
const NOIR = "#000000";
const GRIS = "#595959";

/**
 * Le PDF de l'autorisation, à la manière de la lettre : en-tête d'identité,
 * destinataire, objet, texte, ce qui est autorisé, lieu, date et signature.
 */
function pdfAutorisation(d) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: "A4",
      margins: { top: 50, bottom: 62, left: 56, right: 56 },
      bufferPages: true,
      info: {
        Title: `Autorisation de droit à l'image — ${d.reference}`,
        Author: IDENTITE.nom,
        Subject: `Autorisation d'utilisation de l'image — ${texte(d.evenement)}`,
      },
    });
    const morceaux = [];
    doc.on("data", (m) => morceaux.push(m));
    doc.on("end", () => resolve(Buffer.concat(morceaux)));
    doc.on("error", reject);

    const majeur = d.majeur !== false;
    const largeur = doc.page.width - doc.page.margins.left - doc.page.margins.right;
    const gauche = doc.page.margins.left;

    try { doc.image(LOGO, gauche, 36, { width: 130 }); } catch { /* logo absent : on continue sans */ }
    doc.font("Helvetica").fontSize(8.5).fillColor(GRIS)
      .text(`Référence : ${d.reference}`, gauche, 48, { width: largeur, align: "right" })
      .text(`Version du texte : ${TEXTE_VERSION}`, gauche, 60, { width: largeur, align: "right" });

    doc.y = 96;
    const ligne = (libelle, valeur) => {
      if (!valeur) return;
      doc.font("Helvetica-Bold").fontSize(10).fillColor(NOIR).text(`${libelle} : `, gauche, doc.y, { continued: true, width: largeur });
      doc.font("Helvetica").text(valeur);
      doc.moveDown(0.15);
    };
    if (majeur) {
      ligne("Nom et prénom de la personne concernée", `${nomPropre(d.nom)} ${prenomPropre(d.prenom)}`);
    } else {
      ligne("Nom et prénom de l’enfant mineur(e)", `${nomPropre(d.nom)} ${prenomPropre(d.prenom)}`);
      ligne("Représentant(e) légal(e)", `${nomPropre(d.representant_nom)} ${prenomPropre(d.representant_prenom)} (${texte(d.representant_lien, 40).toLowerCase()})`);
    }
    ligne("Adresse", texte(d.adresse, 200));
    ligne("Numéro de téléphone", texte(d.telephone, 40));
    ligne("Adresse e-mail", texte(d.email, 120));

    doc.moveDown(0.6);
    doc.font("Helvetica-Bold").fontSize(10.5).text("À l’attention de l’Orange Digital Center Sénégal (Sonatel)", gauche, doc.y, { width: largeur });
    doc.moveDown(0.6);
    doc.font("Helvetica-Bold").fontSize(12).fillColor(ORANGE)
      .text(majeur ? "Objet : Autorisation d’utilisation de mon image" : "Objet : Autorisation parentale d’utilisation de l’image d’un(e) mineur(e)", { width: largeur });
    doc.fillColor(NOIR).moveDown(0.6);

    const blocs = texteAutorisation(d);
    const choix = [["Photographies", d.autorise_photo], ["Vidéos", d.autorise_video], ["Enregistrement de la voix", d.autorise_voix]];
    blocs.forEach((bloc, i) => {
      if (bloc.type === "intertitre") {
        doc.moveDown(0.3).font("Helvetica-Bold").fontSize(10).text(`${bloc.texte} :`, gauche, doc.y, { width: largeur });
        doc.moveDown(0.1);
      } else if (bloc.type === "puce") {
        doc.font("Helvetica").fontSize(9.5).text(`–  ${bloc.texte}`, gauche + 14, doc.y, { width: largeur - 14, align: "justify" });
        doc.x = gauche;
      } else {
        doc.font("Helvetica").fontSize(9.5).text(bloc.texte, gauche, doc.y, { width: largeur, align: "justify" });
        doc.moveDown(0.2);
      }
      /* Ce qui est autorisé, en évidence, juste après l'engagement : c'est
         ce que la personne a coché, et ce qu'on vérifie d'abord. */
      if (i === 2) {
        doc.moveDown(0.4);
        const y = doc.y;
        doc.save().rect(gauche, y, largeur, 26).fill("#f2f2f2").restore();
        doc.font("Helvetica-Bold").fontSize(9.5).fillColor(NOIR).text("Ce qui est autorisé :  ", gauche + 10, y + 9, { continued: true });
        doc.font("Helvetica").text(choix.map(([l, v]) => `${l} : ${v ? "OUI" : "NON"}`).join("      "));
        doc.x = gauche;
        doc.y = y + 32;
      }
    });

    /* Lieu et date à gauche, signature à droite : le bloc tient en peu de
       hauteur et reste entier sur une même page. */
    const hauteurSignature = 106;
    if (doc.y + 10 + hauteurSignature > doc.page.height - doc.page.margins.bottom) doc.addPage();
    doc.moveDown(0.6);
    const signeLe = d.signe_le instanceof Date ? d.signe_le : new Date(d.signe_le || Date.now());
    const yBloc = doc.y;
    const colonne = gauche + largeur / 2;
    doc.font("Helvetica").fontSize(10).fillColor(NOIR)
      .text(`Fait à ${texte(d.fait_a, 80)},`, gauche, yBloc, { width: largeur / 2 - 10 })
      .text(`le ${dateLongue(signeLe)}.`, gauche, doc.y, { width: largeur / 2 - 10 });
    doc.font("Helvetica-Bold").fontSize(10)
      .text(majeur ? "Signature de la personne concernée :" : "Signature du représentant légal :", colonne, yBloc, { width: largeur / 2 });
    const ySignature = doc.y + 2;
    try {
      doc.image(d.signature, colonne, ySignature, { fit: [200, 64] });
    } catch { /* signature illisible : la case reste vide */ }
    const signataireNom = majeur ? d.nom : d.representant_nom;
    const signatairePrenom = majeur ? d.prenom : d.representant_prenom;
    doc.font("Helvetica-Bold").fontSize(9.5).text("NOM : ", colonne, ySignature + 68, { continued: true }).font("Helvetica").text(nomPropre(signataireNom));
    doc.font("Helvetica-Bold").text("PRÉNOM : ", colonne, doc.y, { continued: true }).font("Helvetica").text(prenomPropre(signatairePrenom));

    /* Pied de page : la trace de la signature électronique, sur chaque page. */
    const pages = doc.bufferedPageRange();
    for (let i = 0; i < pages.count; i += 1) {
      doc.switchToPage(pages.start + i);
      /* Écrire sous la marge du bas ferait ajouter une page : on la lève le
         temps du pied de page. */
      const marge = doc.page.margins.bottom;
      doc.page.margins.bottom = 0;
      const bas = doc.page.height - 48;
      doc.save().moveTo(gauche, bas - 8).lineTo(gauche + largeur, bas - 8).lineWidth(0.5).strokeColor("#cccccc").stroke().restore();
      doc.font("Helvetica").fontSize(7.5).fillColor(GRIS).text(
        `Signé électroniquement le ${dateLongue(signeLe)} à ${heureDakar(signeLe)} (heure de Dakar) · Référence ${d.reference} · ${IDENTITE.domaine} · Page ${i + 1}/${pages.count}`,
        gauche, bas, { width: largeur, align: "center", lineBreak: false }
      );
      doc.page.margins.bottom = marge;
    }
    doc.end();
  });
}

module.exports = {
  TEXTE_VERSION,
  CONTACT_DONNEES,
  EVENEMENT_GENERIQUE,
  LIENS_REPRESENTANT,
  texteAutorisation,
  signatureValide,
  nouvelleReference,
  nouveauJeton,
  pdfAutorisation,
  nomPropre,
  prenomPropre,
  dateLongue,
};
