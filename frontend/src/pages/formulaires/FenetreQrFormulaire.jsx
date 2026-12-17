import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { AlertTriangle, Copy, Download, ExternalLink } from "lucide-react";
import { Modal, useToast } from "../../components/ui";
import { telechargerAfficheQr } from "../../components/PartageEmargement";
import { dateActivite } from "./helpers";

/**
 * Le QR code d'un formulaire : à projeter, à imprimer en affiche, ou à
 * partager avec son lien.
 *
 * Le lien est celui du formulaire public (/f/…). Il ne change plus une fois
 * le formulaire publié, rattaché à une activité ou rempli : un QR code
 * imprimé reste bon même si l'on renomme le formulaire ensuite.
 */
export default function FenetreQrFormulaire({ form, activite = null, onClose }) {
  const toast = useToast();
  const [qr, setQr] = useState("");
  const lien = `${window.location.origin}/f/${form.slug}`;
  const enLigne = form.status === "active";

  useEffect(() => {
    QRCode.toDataURL(lien, { width: 480, margin: 1, errorCorrectionLevel: "M" })
      .then(setQr)
      .catch(() => setQr(""));
  }, [lien]);

  const copier = async () => {
    try {
      await navigator.clipboard.writeText(lien);
      toast.success("Lien copié.");
    } catch {
      toast.info(lien, { title: "Copie impossible — voici le lien" });
    }
  };

  const sousTitre = activite
    ? [activite.title, dateActivite(activite.activity_date)].filter(Boolean).join(" — ")
    : "Scannez pour répondre";

  return (
    <Modal open onClose={onClose} title="QR code du formulaire" maxWidth="max-w-md">
      <div className="space-y-4">
        <p className="font-bold text-slate-900 dark:text-white">{form.title}</p>

        {!enLigne && (
          <p className="flex items-start gap-2 border-l-4 border-amber-500 bg-amber-50 px-3 py-2 text-sm text-amber-900" role="status">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              Ce formulaire est en <strong>brouillon</strong> : le QR code ne mènera nulle part tant
              qu&apos;il n&apos;est pas mis en ligne.
            </span>
          </p>
        )}

        <div className="flex flex-col items-center gap-3 border border-slate-300 bg-white p-4">
          {qr ? (
            <img src={qr} alt={`QR code du formulaire ${form.title}`} className="h-56 w-56" />
          ) : (
            <div className="flex h-56 w-56 items-center justify-center bg-slate-100 text-sm text-slate-500">Préparation…</div>
          )}
          <p className="break-all text-center font-mono text-xs text-slate-600">{lien}</p>
        </div>

        <div className="grid gap-2 sm:grid-cols-3">
          <button type="button" onClick={copier} className="btn-secondary py-2 text-sm">
            <Copy className="h-4 w-4" aria-hidden="true" /> Copier le lien
          </button>
          <button
            type="button"
            disabled={!qr}
            onClick={() => telechargerAfficheQr({
              dataUrl: qr,
              titre: form.title,
              date: sousTitre,
              nomFichier: `qr-${form.slug}.png`,
            })}
            className="btn-secondary py-2 text-sm disabled:opacity-50"
          >
            <Download className="h-4 w-4" aria-hidden="true" /> Affiche (PNG)
          </button>
          <a
            href={lien}
            target="_blank"
            rel="noopener noreferrer"
            className={`btn-primary py-2 text-sm ${enLigne ? "" : "pointer-events-none opacity-50"}`}
            aria-disabled={!enLigne}
          >
            <ExternalLink className="h-4 w-4" aria-hidden="true" /> Ouvrir
          </a>
        </div>
        <p className="text-xs text-slate-500">
          Le lien ne change pas si vous renommez le formulaire après l&apos;avoir publié : un QR code
          imprimé reste valable.
        </p>
      </div>
    </Modal>
  );
}
