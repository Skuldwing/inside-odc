import { useEffect, useMemo, useState } from "react";
import QRCode from "qrcode";
import {
  QrCode, Search, FileDown, Camera, Video, Mic, Copy, ExternalLink, Download, Ban, Trash2, ShieldCheck, Users, Baby, CalendarDays, Inbox,
} from "lucide-react";
import api from "../api";
import { useAuth } from "../auth/useAuth";
import { PageHeader, StatTile, Modal, useToast, useConfirm } from "../components/ui";
import { telechargerAfficheQr } from "../components/PartageEmargement";

/**
 * Droit à l'image — la gestion.
 *
 * Le QR code et le lien fixes à afficher aux événements (ou celui d'une
 * activité précise), les autorisations signées, leur PDF, le retrait d'une
 * autorisation quand une personne revient sur son accord.
 *
 * Réservé aux admins et à l'équipe ODC (le serveur le vérifie) ; la
 * suppression, aux admins seuls.
 */

function dateHeure(iso) {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("fr-FR", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}
function dateCourte(iso) {
  if (!iso) return "";
  const d = new Date(`${String(iso).slice(0, 10)}T12:00:00`);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" });
}

function Medias({ a }) {
  const items = [[a.autorise_photo, Camera, "Photos"], [a.autorise_video, Video, "Vidéos"], [a.autorise_voix, Mic, "Voix"]];
  return (
    <span className="inline-flex gap-1">
      {items.map(([ok, Icon, libelle]) => (
        <span
          key={libelle}
          title={`${libelle} : ${ok ? "autorisé" : "non autorisé"}`}
          className={`inline-flex h-7 w-7 items-center justify-center ${ok ? "bg-black text-[#FF7900]" : "bg-neutral-100 text-neutral-300 line-through"}`}
        >
          <Icon className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="sr-only">{libelle} : {ok ? "oui" : "non"}</span>
        </span>
      ))}
    </span>
  );
}

/* Le QR code : le lien général, ou celui d'une activité. */
function FenetreQr({ onClose }) {
  const toast = useToast();
  const [activites, setActivites] = useState([]);
  const [activite, setActivite] = useState("");
  const [qr, setQr] = useState("");
  const lien = `${window.location.origin}/droit-image${activite ? `?activite=${activite}` : ""}`;
  const choisie = activites.find((a) => String(a.id) === activite);

  useEffect(() => {
    api.get("/droit-image/activites").then((r) => setActivites(r.data || [])).catch(() => {});
  }, []);
  useEffect(() => {
    QRCode.toDataURL(lien, { width: 480, margin: 1, errorCorrectionLevel: "M" }).then(setQr).catch(() => setQr(""));
  }, [lien]);

  const copier = async () => {
    try { await navigator.clipboard.writeText(lien); toast.success("Lien copié."); }
    catch { toast.info(lien, { title: "Copie impossible — voici le lien" }); }
  };

  return (
    <Modal open onClose={onClose} title="QR code et lien" maxWidth="max-w-xl">
      <div className="space-y-4">
        <div>
          <label htmlFor="qr-activite" className="text-sm font-bold text-slate-900 dark:text-white">Pour quel événement ?</label>
          <select id="qr-activite" className="input mt-1 text-sm" value={activite} onChange={(e) => setActivite(e.target.value)}>
            <option value="">Lien général — la personne choisit l&apos;événement du jour</option>
            {activites.map((a) => (
              <option key={a.id} value={a.id}>{dateCourte(a.date)} — {a.titre}</option>
            ))}
          </select>
          <p className="mt-1 text-xs text-slate-500">
            {activite
              ? "Ce QR code remplit l'événement d'avance : idéal à projeter ou à imprimer pour cette activité."
              : "Le lien général sert pour tous les événements : à garder affiché à l'accueil, sur une tablette ou une affiche."}
          </p>
        </div>
        <div className="flex flex-col items-center gap-3 border border-slate-300 bg-white p-4">
          {qr ? <img src={qr} alt="QR code du formulaire de droit à l'image" className="h-56 w-56" /> : <div className="h-56 w-56 bg-slate-100" />}
          <p className="break-all text-center font-mono text-xs text-slate-600">{lien}</p>
        </div>
        <div className="grid gap-2 sm:grid-cols-3">
          <button type="button" onClick={copier} className="btn-secondary py-2 text-sm"><Copy className="h-4 w-4" /> Copier le lien</button>
          <button
            type="button"
            onClick={() => telechargerAfficheQr({
              dataUrl: qr,
              titre: "Autorisation de droit à l'image",
              date: choisie ? `${choisie.titre} — ${dateCourte(choisie.date)}` : "Orange Digital Center — scannez pour signer",
              nomFichier: `droit-image-qr${activite ? `-${activite}` : ""}.png`,
            })}
            disabled={!qr}
            className="btn-secondary py-2 text-sm"
          >
            <Download className="h-4 w-4" /> Affiche (PNG)
          </button>
          <a href={lien} target="_blank" rel="noopener noreferrer" className="btn-primary py-2 text-sm"><ExternalLink className="h-4 w-4" /> Ouvrir</a>
        </div>
      </div>
    </Modal>
  );
}

function FenetreRetrait({ autorisation, onClose, onFait }) {
  const toast = useToast();
  const [motif, setMotif] = useState("");
  const [envoi, setEnvoi] = useState(false);
  const valider = async () => {
    setEnvoi(true);
    try {
      await api.post(`/droit-image/${autorisation.id}/retrait`, { motif });
      toast.success("Retrait enregistré.");
      onFait();
    } catch (e) {
      toast.error(e?.response?.data?.error || "Le retrait n'a pas pu être enregistré.");
    } finally { setEnvoi(false); }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title="Retirer l'autorisation"
      footer={(
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary px-4 py-2 text-sm" onClick={onClose}>Annuler</button>
          <button type="button" className="btn-primary px-4 py-2 text-sm" disabled={envoi} onClick={valider}>Enregistrer le retrait</button>
        </div>
      )}
    >
      <div className="space-y-3 text-sm">
        <p>
          <strong>{autorisation.prenom} {autorisation.nom}</strong> revient sur son accord pour « {autorisation.evenement} ».
          À partir d&apos;aujourd&apos;hui, ses photos, vidéos et enregistrements ne doivent plus être utilisés dans de nouvelles publications.
        </p>
        <p className="text-slate-600">Rien n&apos;est supprimé : le retrait est daté et apparaît dans la liste.</p>
        <label className="block">
          <span className="font-bold">Motif ou origine de la demande</span>
          <input className="input mt-1 text-sm" value={motif} onChange={(e) => setMotif(e.target.value)} placeholder="Ex. demande reçue par e-mail le 12 janvier" />
        </label>
      </div>
    </Modal>
  );
}

export default function DroitsImage() {
  const toast = useToast();
  const confirm = useConfirm();
  const { role } = useAuth();
  const [donnees, setDonnees] = useState({ autorisations: [], totaux: {}, evenements: [] });
  const [chargement, setChargement] = useState(true);
  const [q, setQ] = useState("");
  const [evenement, setEvenement] = useState("");
  const [qrOuvert, setQrOuvert] = useState(false);
  const [retrait, setRetrait] = useState(null);

  const charger = async () => {
    setChargement(true);
    try {
      const r = await api.get("/droit-image", { params: { q: q.trim() || undefined, evenement: evenement || undefined } });
      setDonnees(r.data || { autorisations: [], totaux: {}, evenements: [] });
    } catch {
      toast.error("Les autorisations n'ont pas pu être chargées.");
    } finally { setChargement(false); }
  };
  useEffect(() => {
    const t = setTimeout(charger, q ? 300 : 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, evenement]);

  const ouvrirPdf = async (a, telecharger = false) => {
    try {
      const r = await api.get(`/droit-image/${a.id}/pdf`, { responseType: "blob" });
      const url = URL.createObjectURL(new Blob([r.data], { type: "application/pdf" }));
      const lien = document.createElement("a");
      lien.href = url;
      if (telecharger) lien.download = `droit-image-${a.reference}-${a.nom}-${a.prenom}.pdf`;
      else lien.target = "_blank";
      document.body.appendChild(lien); lien.click(); lien.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch { toast.error("Le PDF n'a pas pu être ouvert."); }
  };

  const supprimer = async (a) => {
    const ok = await confirm({
      title: `Supprimer l'autorisation de ${a.prenom} ${a.nom} ?`,
      body: "Le PDF signé est effacé définitivement. À réserver à une saisie d'essai ou à une demande d'effacement ; pour un simple changement d'avis, utilisez « Retirer ».",
      destructive: true,
    });
    if (!ok) return;
    try { await api.delete(`/droit-image/${a.id}`); toast.success("Autorisation supprimée."); charger(); }
    catch (e) { toast.error(e?.response?.data?.error || "La suppression a échoué."); }
  };

  const t = donnees.totaux || {};
  const liste = donnees.autorisations || [];
  const evenementsFiltre = useMemo(() => donnees.evenements || [], [donnees.evenements]);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Gestion"
        title="Droit à l'image"
        subtitle="Les autorisations signées en ligne lors des événements de l'Orange Digital Center, avec leur PDF."
        actions={(
          <button type="button" className="btn-primary" onClick={() => setQrOuvert(true)}>
            <QrCode className="h-4 w-4" aria-hidden="true" /> QR code et lien
          </button>
        )}
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Autorisations signées" value={t.total ?? 0} icon={ShieldCheck} />
        <StatTile label="Ce mois-ci" value={t.ce_mois ?? 0} icon={CalendarDays} />
        <StatTile label="Autorisations parentales" value={t.mineurs ?? 0} icon={Baby} hint="Pour des mineurs" />
        <StatTile label="Retirées" value={t.retirees ?? 0} icon={Ban} tone={t.retirees ? "warning" : "neutral"} />
      </div>

      <section className="bande-outils flex flex-col gap-3 sm:flex-row sm:items-center">
        <label className="relative block flex-1">
          <span className="sr-only">Rechercher</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" aria-hidden="true" />
          <input type="search" className="input pl-9" placeholder="Nom, téléphone, e-mail ou référence…" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        <select className="input sm:w-80" value={evenement} onChange={(e) => setEvenement(e.target.value)} aria-label="Événement">
          <option value="">Tous les événements</option>
          {evenementsFiltre.map((e) => (
            <option key={e.evenement} value={e.evenement}>{e.evenement} ({e.total})</option>
          ))}
        </select>
      </section>

      {chargement && !liste.length ? (
        <div className="border border-slate-300 bg-white p-6 text-center text-sm text-slate-500 dark:border-slate-700 dark:bg-slate-900">Chargement…</div>
      ) : !liste.length ? (
        <div className="border-2 border-dashed border-slate-300 px-6 py-12 text-center dark:border-slate-700">
          <Inbox className="mx-auto mb-3 h-10 w-10 text-slate-300" aria-hidden="true" />
          <p className="font-bold text-slate-800 dark:text-slate-100">{q || evenement ? "Aucune autorisation ne correspond." : "Aucune autorisation signée pour l'instant."}</p>
          {!q && !evenement && (
            <p className="mx-auto mt-1 max-w-md text-sm text-slate-500">
              Affichez le QR code à l&apos;accueil de votre prochain événement : chaque personne signe sur son téléphone, et son autorisation arrive ici en PDF.
            </p>
          )}
        </div>
      ) : (
        <div className="overflow-hidden border border-slate-300 bg-white dark:border-slate-700 dark:bg-slate-900">
          <div className="hidden grid-cols-[minmax(0,1.3fr)_minmax(0,1.4fr)_auto_9rem_auto] gap-4 bg-black px-4 py-2.5 text-xs font-bold uppercase tracking-wider text-white md:grid">
            <span>Personne</span><span>Événement</span><span>Autorise</span><span>Signée le</span><span className="w-[8.5rem] text-right">Actions</span>
          </div>
          <ul className="divide-y divide-slate-200 dark:divide-slate-700">
            {liste.map((a) => (
              <li key={a.id} className={`grid gap-2 px-4 py-3 md:grid-cols-[minmax(0,1.3fr)_minmax(0,1.4fr)_auto_9rem_auto] md:items-center md:gap-4 ${a.retire_le ? "bg-amber-50/60 dark:bg-amber-950/20" : ""}`}>
                <div className="min-w-0">
                  <p className="truncate font-bold text-slate-900 dark:text-white">{a.prenom} {a.nom}</p>
                  <p className="truncate text-xs text-slate-500">
                    {a.majeur ? a.telephone : `Mineur(e) · signé par ${a.representant_prenom} ${a.representant_nom} (${String(a.representant_lien || "").toLowerCase()})`}
                  </p>
                  {a.retire_le && (
                    <p className="mt-0.5 text-xs font-bold text-amber-800 dark:text-amber-300">
                      Retirée le {dateCourte(a.retire_le)}{a.retire_motif ? ` — ${a.retire_motif}` : ""}
                    </p>
                  )}
                </div>
                <div className="min-w-0 text-sm">
                  <p className="truncate font-semibold text-slate-800 dark:text-slate-200" title={a.evenement}>{a.evenement}</p>
                  <p className="text-xs text-slate-500">{dateCourte(a.evenement_date)}{a.copie_envoyee ? " · copie envoyée par e-mail" : ""}</p>
                </div>
                <Medias a={a} />
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  {dateHeure(a.signe_le)}
                  <span className="block font-mono text-[11px] text-slate-400">{a.reference}</span>
                </p>
                <div className="flex gap-1 md:justify-end">
                  <button type="button" className="icon-btn" title="Voir le PDF" aria-label="Voir le PDF" onClick={() => ouvrirPdf(a)}><FileDown className="h-4 w-4" /></button>
                  <button type="button" className="icon-btn" title="Télécharger le PDF" aria-label="Télécharger le PDF" onClick={() => ouvrirPdf(a, true)}><Download className="h-4 w-4" /></button>
                  {!a.retire_le && (
                    <button type="button" className="icon-btn" title="Retirer l'autorisation" aria-label="Retirer l'autorisation" onClick={() => setRetrait(a)}><Ban className="h-4 w-4" /></button>
                  )}
                  {role === "admin" && (
                    <button type="button" className="icon-btn icon-btn-danger" title="Supprimer" aria-label="Supprimer" onClick={() => supprimer(a)}><Trash2 className="h-4 w-4" /></button>
                  )}
                </div>
              </li>
            ))}
          </ul>
          <p className="flex items-center gap-1.5 border-t border-slate-200 px-4 py-2 text-xs text-slate-500 dark:border-slate-700">
            <Users className="h-3.5 w-3.5" aria-hidden="true" /> {liste.length} autorisation{liste.length > 1 ? "s" : ""} affichée{liste.length > 1 ? "s" : ""}
          </p>
        </div>
      )}

      {qrOuvert && <FenetreQr onClose={() => setQrOuvert(false)} />}
      {retrait && <FenetreRetrait autorisation={retrait} onClose={() => setRetrait(null)} onFait={() => { setRetrait(null); charger(); }} />}
    </div>
  );
}
