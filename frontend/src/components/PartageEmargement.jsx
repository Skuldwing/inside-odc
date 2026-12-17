import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { Check, Copy, Download, ExternalLink, Loader2, QrCode, Video } from "lucide-react";
import api from "../api";
import { useAuth } from "../auth/useAuth";

/**
 * Qui peut sortir le QR code et le lien d'émargement d'une activité.
 *
 * L'administrateur : toujours. Le partenaire et le coach : pour une activité
 * en ligne seulement — c'est là qu'il n'y a pas d'autre liste de présence
 * possible. En présentiel, la liste se fait sur la feuille signée et
 * s'importe.
 */
export function qrAutorise(role, activity) {
  return role === "admin" || activity?.mode === "ligne";
}

/**
 * Le QR code et le lien de la liste de présence, à partager tout de suite.
 *
 * Montré dès qu'une activité vient d'être créée : le partenaire repartait de
 * la fenêtre de création sans rien à donner aux participants, et devait
 * retrouver l'activité, l'ouvrir et chercher le bouton « QR Code & Lien ».
 * Pour une formation en ligne, c'est pourtant la seule liste de présence
 * possible : le lien collé dans le chat de la visio, ou le QR code affiché en
 * partage d'écran. Chaque participant remplit le formulaire et s'ajoute
 * lui-même à la liste.
 *
 * Le serveur décide si le formulaire est ouvert (ODC peut fermer l'émargement
 * par lien pour un partenaire, et le formulaire se ferme après la date de
 * l'activité) : on le lui demande, plutôt que de montrer un QR code qui
 * mènerait à un refus.
 */

const COULEUR_QR = { dark: "#000000", light: "#ffffff" };

/* Le motif de fermeture tel que le serveur le donne (form.emargement_motif),
   ou déduit des deux drapeaux pour un serveur qui ne le donne pas encore.
   Pour qui n'est pas administrateur, une activité fermée à la main chez un
   partenaire dont la convention ferme l'émargement ne se rouvre que par ODC :
   c'est ce qu'il faut lui dire, pas « Rouvrir ». */
export function motifEmargement(form, admin = true) {
  if (!form) return null;
  if (form.emargement_motif !== undefined) {
    if (form.emargement_motif === "fermee" && form.emargement_convention === false && !admin) return "convention";
    return form.emargement_motif;
  }
  if (form.emargement_actif === false) return "convention";
  return form.is_open === false ? "date" : null;
}

/* Ouvrir l'émargement d'une activité (le serveur dit non si on n'en a pas le
   droit, et pourquoi). */
export function ouvrirEmargement(activityId) {
  return api.patch(`/activities/${activityId}/emargement`, { ouvrir: true });
}

/**
 * Pourquoi le QR code et le lien ne mènent à rien, et ce qu'on peut y faire.
 *
 * Montré à la place du QR code quand l'émargement est fermé : un code qui
 * mène à « Inscription en ligne indisponible » ne sert qu'à faire perdre du
 * temps à une salle entière — ou à une visio.
 *
 *   fermee      fermé sur l'activité : son responsable ou ODC le rouvre ;
 *   convention  le partenaire n'a pas l'émargement par lien : ODC seul peut
 *               l'ouvrir, pour cette activité ;
 *   date        le dernier jour est passé.
 */
export function EtatEmargement({ motif, admin = false, partenaire = "", peutAgir = false, enCours = false, onOuvrir = null }) {
  if (!motif) return null;
  let titre;
  let texte;
  let action = null;
  if (motif === "fermee") {
    titre = "L'émargement est fermé sur cette activité.";
    texte = "Le QR code et le lien affichent « Inscription en ligne indisponible » tant qu'il n'est pas rouvert.";
    if (peutAgir && onOuvrir) action = "Rouvrir l'émargement";
  } else if (motif === "convention" && admin) {
    titre = "Fermé par le réglage du partenaire.";
    texte = `${partenaire ? `« ${partenaire} »` : "Le partenaire de cette activité"} n'a pas l'émargement par lien et QR code (réglage de sa fiche partenaire). Vous pouvez l'ouvrir pour cette activité seulement : ses autres activités restent fermées.`;
    if (onOuvrir) action = "Ouvrir pour cette activité";
  } else if (motif === "convention") {
    titre = "Fermé pour votre structure.";
    texte = "ODC a fermé l'émargement par lien et QR code pour vos activités. Demandez-lui de l'ouvrir pour celle-ci ; en attendant, importez la liste de présence.";
  } else {
    titre = "La date de l'activité est passée.";
    texte = "Le formulaire n'accepte plus d'inscriptions. Si la formation dure plusieurs jours, renseignez sa date de fin en modifiant l'activité : le lien restera ouvert jusqu'à ce jour-là.";
  }
  return (
    <div className="border-l-4 border-amber-500 bg-amber-50 px-3 py-2.5 text-left text-sm text-amber-900" role="status">
      <p className="font-bold">{titre}</p>
      <p className="mt-0.5 text-xs leading-relaxed">{texte}</p>
      {action && (
        <button type="button" onClick={onOuvrir} disabled={enCours} className="btn-primary mt-2 px-3 py-1.5 text-xs disabled:opacity-50">
          {enCours ? "Un instant…" : action}
        </button>
      )}
    </div>
  );
}

function dateLisible(valeur) {
  if (!valeur) return "";
  const d = new Date(String(valeur).slice(0, 10) + "T12:00:00");
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });
}

/* Une affiche à imprimer ou à projeter : le QR code, le titre, la date. */
export function telechargerAfficheQr({ dataUrl, titre, date, id, nomFichier }) {
  const qr = 400;
  const marge = 24;
  const texte = 72;
  const toile = document.createElement("canvas");
  toile.width = qr + marge * 2;
  toile.height = qr + marge * 2 + texte;
  const ctx = toile.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, toile.width, toile.height);
  const img = new Image();
  img.onload = () => {
    ctx.drawImage(img, marge, marge, qr, qr);
    const largeur = toile.width - marge * 2;
    ctx.textAlign = "center";
    ctx.fillStyle = "#000000";
    ctx.font = "bold 20px Helvetica, Arial, sans-serif";
    ctx.fillText(titre || "", toile.width / 2, qr + marge + 32, largeur);
    if (date) {
      ctx.fillStyle = "#595959";
      ctx.font = "16px Helvetica, Arial, sans-serif";
      ctx.fillText(date, toile.width / 2, qr + marge + 58, largeur);
    }
    const a = document.createElement("a");
    a.href = toile.toDataURL("image/png");
    a.download = nomFichier || `emargement-qr-${id}.png`;
    a.click();
  };
  img.src = dataUrl;
}

export default function PartageEmargement({ activity }) {
  const { role } = useAuth();
  const autorise = qrAutorise(role, activity);
  const id = autorise ? activity?.id : null;
  const lien = id ? `${window.location.origin}/checkin/${id}` : "";
  const enLigne = activity?.mode === "ligne";
  const [etat, setEtat] = useState({ chargement: true, ouvert: false, motif: null });
  const [dataUrl, setDataUrl] = useState("");
  const [copie, setCopie] = useState(false);
  const [ouverture, setOuverture] = useState(false);
  const [erreur, setErreur] = useState("");
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!id) return;
    let annule = false;
    api
      .get(`/activities/${id}`)
      .then(({ data }) => {
        if (annule) return;
        const form = data?.form || {};
        setEtat({ chargement: false, ouvert: Boolean(form.is_open), motif: motifEmargement(form, role === "admin") });
      })
      .catch(() => !annule && setEtat({ chargement: false, ouvert: true, motif: null }));
    QRCode.toDataURL(lien, { width: 400, margin: 2, color: COULEUR_QR })
      .then((url) => !annule && setDataUrl(url))
      .catch(() => {});
    return () => {
      annule = true;
    };
  }, [id, lien, version, role]);

  if (!id) return null;

  const ouvrir = async () => {
    setOuverture(true);
    setErreur("");
    try {
      await ouvrirEmargement(id);
      setVersion((v) => v + 1);
    } catch (e) {
      setErreur(e?.response?.data?.error || "L'émargement n'a pas pu être ouvert.");
    } finally {
      setOuverture(false);
    }
  };

  const copier = async () => {
    try {
      await navigator.clipboard.writeText(lien);
      setCopie(true);
      setTimeout(() => setCopie(false), 2000);
    } catch {
      /* Le presse-papiers peut être refusé : le lien reste lisible et
         sélectionnable juste au-dessus. */
    }
  };

  return (
    <section className="border border-slate-300 bg-white p-4" aria-labelledby={`partage-emargement-${id}`}>
      <div className="flex items-start gap-2">
        {enLigne ? <Video className="mt-0.5 h-5 w-5 shrink-0 text-orange-500" aria-hidden="true" /> : <QrCode className="mt-0.5 h-5 w-5 shrink-0 text-orange-500" aria-hidden="true" />}
        <div className="min-w-0">
          <h3 id={`partage-emargement-${id}`} className="font-bold text-slate-900">
            Liste de présence : QR code et lien du formulaire
          </h3>
          <p className="mt-0.5 text-sm text-slate-600">
            {enLigne
              ? "Formation en ligne : collez le lien dans le chat de la visioconférence, ou affichez le QR code en partage d'écran. Chaque participant remplit le formulaire et s'ajoute lui-même à la liste de présence."
              : "Affichez ou imprimez le QR code dans la salle : chaque participant le scanne, remplit le formulaire et s'ajoute lui-même à la liste de présence."}
          </p>
        </div>
      </div>

      {etat.chargement ? (
        <p className="mt-3 flex items-center gap-2 text-sm text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Préparation du QR code…
        </p>
      ) : !etat.ouvert ? (
        <div className="mt-3 space-y-2">
          <EtatEmargement
            motif={etat.motif || "date"}
            admin={role === "admin"}
            partenaire={activity.partner_name}
            peutAgir
            enCours={ouverture}
            onOuvrir={ouvrir}
          />
          {erreur && <p className="text-xs font-semibold text-red-700" role="alert">{erreur}</p>}
        </div>
      ) : (
        <div className="mt-3 flex flex-col gap-4 sm:flex-row sm:items-start">
          {dataUrl ? (
            <img src={dataUrl} alt={`QR code de la liste de présence de « ${activity.title || "l'activité"} »`} className="h-40 w-40 shrink-0 border border-slate-300" />
          ) : (
            <div className="flex h-40 w-40 shrink-0 items-center justify-center border border-slate-300 bg-slate-50">
              <QrCode className="h-10 w-10 text-slate-300" aria-hidden="true" />
            </div>
          )}
          <div className="min-w-0 flex-1 space-y-3">
            <div>
              <p className="text-xs font-bold uppercase tracking-wide text-slate-500">Lien du formulaire</p>
              <p className="mt-1 break-all border border-slate-300 bg-slate-50 px-3 py-2 font-mono text-sm text-slate-900">{lien}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={copier} className="btn-primary text-sm">
                {copie ? <Check className="h-4 w-4" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}
                {copie ? "Lien copié" : "Copier le lien"}
              </button>
              <button
                type="button"
                disabled={!dataUrl}
                onClick={() => telechargerAfficheQr({ dataUrl, titre: activity.title, date: dateLisible(activity.activity_date || activity.date), id })}
                className="btn-secondary px-4 py-2.5 text-sm disabled:opacity-50"
              >
                <Download className="h-4 w-4" aria-hidden="true" /> Télécharger le QR code
              </button>
              <a href={lien} target="_blank" rel="noopener noreferrer" className="btn-ghost border border-slate-300 text-sm">
                <ExternalLink className="h-4 w-4" aria-hidden="true" /> Ouvrir le formulaire
              </a>
            </div>
            <p className="text-xs text-slate-500">
              Le formulaire reste ouvert jusqu&apos;à la fin du jour de l&apos;activité. Vous retrouvez ce QR code et
              ce lien à tout moment : bouton « QR code » sur la carte de l&apos;activité, ou « QR Code &amp; Lien » sur sa fiche.
            </p>
          </div>
        </div>
      )}
    </section>
  );
}
