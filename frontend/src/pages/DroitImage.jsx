import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  Camera, Video, Mic, Check, ChevronDown, Download, RotateCcw, AlertCircle, CalendarDays, MapPin, ShieldCheck, Loader2,
} from "lucide-react";
import SignaturePad from "../components/SignaturePad";

/**
 * Autorisation de droit à l'image — la page publique.
 *
 * Un lien et un QR code fixes, valables pour tous les événements ; un QR
 * code propre à une activité (« ?activite=ID ») remplit l'événement
 * d'avance. La personne dit qui est photographié (elle, ou son enfant
 * mineur), ce qu'elle autorise, lit le texte, signe. Le serveur produit le
 * PDF de l'autorisation et, si une adresse est donnée, l'envoie en copie.
 *
 * Pensée pour un téléphone tenu d'une main à l'entrée d'une salle, et pour
 * une tablette posée à l'accueil : après l'envoi, « Nouvelle autorisation »
 * repart d'un formulaire vide en gardant l'événement.
 */

function apiBase() {
  return import.meta.env.VITE_API_URL || "http://localhost:3000";
}

async function lire(url, options) {
  const res = await fetch(`${apiBase()}${url}`, options);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error || "Le service ne répond pas. Réessayez dans un instant.");
  return data;
}

function dateLongue(iso) {
  if (!iso) return "";
  const d = new Date(`${String(iso).slice(0, 10)}T12:00:00`);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
}

const VIDE = {
  majeur: true,
  nom: "", prenom: "", telephone: "", email: "", adresse: "",
  representant_nom: "", representant_prenom: "", representant_lien: "",
  autorise_photo: false, autorise_video: false, autorise_voix: false,
  fait_a: "", accepte: false,
};

const AUTORISATIONS = [
  { cle: "autorise_photo", libelle: "Photos", Icon: Camera },
  { cle: "autorise_video", libelle: "Vidéos", Icon: Video },
  { cle: "autorise_voix", libelle: "Voix", aide: "interviews, témoignages", Icon: Mic },
];

function Bloc({ numero, titre, children }) {
  return (
    <section className="bg-white px-5 py-5 sm:px-7">
      <h2 className="mb-4 flex items-center gap-3 text-lg font-bold text-black">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center bg-black text-sm text-white">{numero}</span>
        {titre}
      </h2>
      <div className="space-y-4">{children}</div>
    </section>
  );
}

function Saisie({ id, libelle, aide, obligatoire, ...props }) {
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-bold text-black">
        {libelle}{obligatoire && <span className="ml-0.5 text-[#F16E00]" aria-hidden="true">*</span>}
        {!obligatoire && <span className="ml-1 font-normal text-neutral-500">(facultatif)</span>}
      </label>
      {aide && <p className="text-xs text-neutral-500">{aide}</p>}
      <input
        id={id}
        className="mt-1 w-full border-2 border-neutral-300 bg-white px-3 py-2.5 text-base text-black outline-none transition-colors focus:border-black"
        {...props}
      />
    </div>
  );
}

export default function DroitImage() {
  const [params] = useSearchParams();
  const activiteParam = Number(params.get("activite")) || null;

  const [chargement, setChargement] = useState(true);
  const [evenements, setEvenements] = useState([]);
  const [liens, setLiens] = useState(["Mère", "Père", "Tuteur ou tutrice légal(e)"]);
  const [evenementFixe, setEvenementFixe] = useState(null);
  /* L'événement choisi : l'id d'une activité, ou « autre » (saisie libre). */
  const [choix, setChoix] = useState("");
  const [autreNom, setAutreNom] = useState("");
  const [autreDate, setAutreDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [v, setV] = useState(VIDE);
  const [texte, setTexte] = useState(null);
  const [texteOuvert, setTexteOuvert] = useState(false);
  const [signe, setSigne] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState("");
  const [resultat, setResultat] = useState(null);
  const signature = useRef(null);
  const haut = useRef(null);

  useEffect(() => {
    document.title = "Autorisation de droit à l'image — Orange Digital Center";
    (async () => {
      try {
        const liste = await lire("/droit-image/public/evenements");
        setEvenements(liste.evenements || []);
        if (Array.isArray(liste.liens_representant) && liste.liens_representant.length) setLiens(liste.liens_representant);
        if (activiteParam) {
          try {
            const e = await lire(`/droit-image/public/evenements/${activiteParam}`);
            setEvenementFixe(e);
            setChoix(String(e.id));
          } catch { /* activité inconnue : on propose la liste */ }
        } else if ((liste.evenements || []).length === 1) {
          setChoix(String(liste.evenements[0].id));
        }
      } catch (e) {
        setErreur(e.message);
      } finally {
        setChargement(false);
      }
    })();
  }, [activiteParam]);

  const evenementChoisi = useMemo(() => {
    if (choix === "autre") return { titre: autreNom.trim(), date: autreDate, id: null };
    const e = evenementFixe && String(evenementFixe.id) === choix ? evenementFixe : evenements.find((x) => String(x.id) === choix);
    return e ? { titre: [e.titre, e.lieu].filter(Boolean).join(", "), date: e.date, id: e.id } : null;
  }, [choix, autreNom, autreDate, evenements, evenementFixe]);

  const maj = (patch) => setV((p) => ({ ...p, ...patch }));

  /* Le texte complet, rempli avec ce qui est saisi, à l'ouverture. */
  const ouvrirTexte = async () => {
    const ouvrir = !texteOuvert;
    setTexteOuvert(ouvrir);
    if (!ouvrir) return;
    try {
      const t = await lire("/droit-image/public/texte", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...v, evenement: evenementChoisi?.titre || "", evenement_date: evenementChoisi?.date || null }),
      });
      setTexte(t);
    } catch (e) {
      setTexte({ blocs: [{ type: "paragraphe", texte: e.message }] });
    }
  };

  const manques = () => {
    const m = [];
    if (!evenementChoisi?.titre) m.push("l'événement");
    if (!v.nom.trim() || !v.prenom.trim()) m.push(v.majeur ? "vos nom et prénom" : "les nom et prénom de l'enfant");
    if (!v.majeur && (!v.representant_nom.trim() || !v.representant_prenom.trim())) m.push("vos nom et prénom");
    if (!v.majeur && !v.representant_lien) m.push("votre lien avec l'enfant");
    if (v.telephone.replace(/\D/g, "").length < 7) m.push("un numéro de téléphone");
    if (v.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.email.trim())) m.push("une adresse e-mail valide (ou aucune)");
    if (!v.autorise_photo && !v.autorise_video && !v.autorise_voix) m.push("au moins une autorisation");
    if (!v.accepte) m.push("votre accord sur le texte");
    if (!v.fait_a.trim()) m.push("le lieu (« Fait à »)");
    if (!signe) m.push("votre signature");
    return m;
  };

  const envoyer = async (e) => {
    e.preventDefault();
    setErreur("");
    const m = manques();
    if (m.length) {
      setErreur(`Il manque ${m.join(", ")}.`);
      return;
    }
    const image = signature.current?.image();
    if (!image) {
      setErreur("La signature est trop courte : signez de nouveau dans le cadre.");
      return;
    }
    setEnvoi(true);
    try {
      const r = await lire("/droit-image/public", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ...v,
          activity_id: evenementChoisi.id,
          evenement: evenementChoisi.titre,
          evenement_date: evenementChoisi.date,
          signature: image,
        }),
      });
      setResultat({ ...r, email: v.email.trim(), qui: v.majeur ? v.prenom.trim() : v.representant_prenom.trim() });
      requestAnimationFrame(() => haut.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
    } catch (err) {
      setErreur(err.message);
    } finally {
      setEnvoi(false);
    }
  };

  const recommencer = () => {
    setV(VIDE);
    setSigne(false);
    setTexte(null);
    setTexteOuvert(false);
    setErreur("");
    setResultat(null);
    requestAnimationFrame(() => haut.current?.scrollIntoView({ block: "start" }));
  };

  const majeur = v.majeur;

  return (
    <div className="police-formulaire min-h-screen bg-[#eeeeee]">
      <header ref={haut} className="scroll-mt-0 border-b-4 border-[#FF7900] bg-black">
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-4 px-5 py-4 sm:px-7">
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#FF7900]">Orange Digital Center Sénégal</p>
            <h1 className="text-xl font-bold leading-tight text-white sm:text-2xl">Autorisation de droit à l&apos;image</h1>
          </div>
          <img src="/logo-odc-sonatel.png" alt="Orange Digital Center — Sonatel" className="h-11 w-auto shrink-0 bg-white p-1" />
        </div>
      </header>

      <main className="mx-auto max-w-2xl space-y-3 px-0 py-4 sm:px-4 sm:py-6">
        {resultat ? (
          <section className="bg-white px-5 py-8 sm:px-7">
            <span className="flex h-12 w-12 items-center justify-center bg-[#FF7900] text-black">
              <Check className="h-7 w-7" strokeWidth={3} aria-hidden="true" />
            </span>
            <h2 className="mt-4 text-2xl font-bold text-black">Merci{resultat.qui ? `, ${resultat.qui}` : ""} !</h2>
            <p className="mt-2 text-neutral-700">
              Votre autorisation est enregistrée sous la référence <strong className="font-mono">{resultat.reference}</strong>.
            </p>
            {resultat.copie_envoyee && (
              <p className="mt-1 text-neutral-700">Une copie en PDF vient de vous être envoyée à <strong>{resultat.email}</strong>.</p>
            )}
            <div className="mt-6 flex flex-col gap-2 sm:flex-row">
              <a
                href={`${apiBase()}/droit-image/public/${encodeURIComponent(resultat.reference)}/pdf?jeton=${encodeURIComponent(resultat.jeton)}`}
                className="inline-flex items-center justify-center gap-2 bg-[#FF7900] px-5 py-3 text-sm font-bold text-black hover:bg-black hover:text-white"
              >
                <Download className="h-4 w-4" aria-hidden="true" /> Télécharger mon autorisation (PDF)
              </a>
              <button
                type="button"
                onClick={recommencer}
                className="inline-flex items-center justify-center gap-2 border-2 border-black px-5 py-3 text-sm font-bold text-black hover:bg-black hover:text-white"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" /> Nouvelle autorisation
              </button>
            </div>
            <p className="mt-4 text-xs text-neutral-500">
              Le lien de téléchargement reste valable sept jours. « Nouvelle autorisation » sert à faire signer une autre personne, ou un autre enfant, sur cet appareil.
            </p>
          </section>
        ) : (
          <form onSubmit={envoyer} className="space-y-3" noValidate>
            <section className="bg-white px-5 py-4 text-sm leading-relaxed text-neutral-700 sm:px-7">
              Lors de nos événements, nous prenons des photos et des vidéos pour faire connaître les activités de
              l&apos;Orange Digital Center. Cette autorisation nous permet de les utiliser. Elle prend deux minutes, et
              vous pouvez la retirer à tout moment.
            </section>

            {/* 1. L'événement */}
            <Bloc numero="1" titre="L'événement">
              {chargement ? (
                <p className="flex items-center gap-2 text-sm text-neutral-500"><Loader2 className="h-4 w-4 animate-spin" /> Chargement…</p>
              ) : evenementFixe && choix === String(evenementFixe.id) ? (
                <div className="border-l-4 border-[#FF7900] bg-neutral-100 px-4 py-3">
                  <p className="font-bold text-black">{evenementFixe.titre}</p>
                  <p className="mt-0.5 flex flex-wrap gap-x-4 text-sm text-neutral-600">
                    {evenementFixe.date && <span className="inline-flex items-center gap-1"><CalendarDays className="h-3.5 w-3.5" />{dateLongue(evenementFixe.date)}</span>}
                    {evenementFixe.lieu && <span className="inline-flex items-center gap-1"><MapPin className="h-3.5 w-3.5" />{evenementFixe.lieu}</span>}
                  </p>
                  <button type="button" onClick={() => setChoix("")} className="mt-2 text-xs font-bold text-neutral-700 underline">
                    Ce n&apos;est pas le bon événement ?
                  </button>
                </div>
              ) : (
                <div className="space-y-2" role="radiogroup" aria-label="Événement">
                  {evenements.map((e) => (
                    <button
                      key={e.id}
                      type="button"
                      role="radio"
                      aria-checked={choix === String(e.id)}
                      onClick={() => setChoix(String(e.id))}
                      className={`flex w-full items-start gap-3 border-2 px-4 py-3 text-left transition-colors ${choix === String(e.id) ? "border-black bg-[#FFF6EE]" : "border-neutral-300 hover:border-neutral-500"}`}
                    >
                      <span className={`mt-1 h-4 w-4 shrink-0 rounded-full border-2 ${choix === String(e.id) ? "border-[#FF7900] bg-[#FF7900]" : "border-neutral-400"}`} />
                      <span>
                        <span className="block font-bold text-black">{e.titre}</span>
                        <span className="block text-sm text-neutral-600">{[dateLongue(e.date), e.lieu].filter(Boolean).join(" · ")}</span>
                      </span>
                    </button>
                  ))}
                  <button
                    type="button"
                    role="radio"
                    aria-checked={choix === "autre"}
                    onClick={() => setChoix("autre")}
                    className={`flex w-full items-center gap-3 border-2 px-4 py-3 text-left font-bold transition-colors ${choix === "autre" ? "border-black bg-[#FFF6EE]" : "border-neutral-300 hover:border-neutral-500"}`}
                  >
                    <span className={`h-4 w-4 shrink-0 rounded-full border-2 ${choix === "autre" ? "border-[#FF7900] bg-[#FF7900]" : "border-neutral-400"}`} />
                    {evenements.length ? "Un autre événement" : "Indiquer l'événement"}
                  </button>
                  {choix === "autre" && (
                    <div className="grid gap-3 border-l-4 border-neutral-300 pl-4 sm:grid-cols-[1fr_auto]">
                      <Saisie id="ev-nom" libelle="Nom de l'événement" obligatoire value={autreNom} onChange={(e) => setAutreNom(e.target.value)} placeholder="Ex. Orange Summer Challenge — finale" />
                      <Saisie id="ev-date" libelle="Date" obligatoire type="date" value={autreDate} onChange={(e) => setAutreDate(e.target.value)} />
                    </div>
                  )}
                </div>
              )}
            </Bloc>

            {/* 2. Qui */}
            <Bloc numero="2" titre="Qui sera photographié(e) ou filmé(e) ?">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Personne concernée">
                {[[true, "Moi-même", "J'ai 18 ans ou plus"], [false, "Mon enfant", "Il ou elle a moins de 18 ans"]].map(([valeur, titre, aide]) => (
                  <button
                    key={titre}
                    type="button"
                    role="radio"
                    aria-checked={majeur === valeur}
                    onClick={() => maj({ majeur: valeur })}
                    className={`border-2 px-4 py-3 text-left transition-colors ${majeur === valeur ? "border-black bg-[#FFF6EE]" : "border-neutral-300 hover:border-neutral-500"}`}
                  >
                    <span className="block font-bold text-black">{titre}</span>
                    <span className="block text-sm text-neutral-600">{aide}</span>
                  </button>
                ))}
              </div>

              {!majeur && (
                <p className="bg-neutral-100 px-3 py-2 text-sm text-neutral-700">
                  Un(e) mineur(e) ne peut pas signer seul(e) : c&apos;est vous, son parent ou tuteur, qui signez pour lui ou pour elle.
                </p>
              )}

              {!majeur && <p className="text-sm font-bold uppercase tracking-wider text-neutral-500">L&apos;enfant</p>}
              <div className="grid gap-3 sm:grid-cols-2">
                <Saisie id="nom" libelle="Nom" obligatoire autoComplete={majeur ? "family-name" : "off"} value={v.nom} onChange={(e) => maj({ nom: e.target.value })} />
                <Saisie id="prenom" libelle="Prénom" obligatoire autoComplete={majeur ? "given-name" : "off"} value={v.prenom} onChange={(e) => maj({ prenom: e.target.value })} />
              </div>

              {!majeur && (
                <>
                  <p className="text-sm font-bold uppercase tracking-wider text-neutral-500">Vous, son représentant légal</p>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Saisie id="r-nom" libelle="Votre nom" obligatoire autoComplete="family-name" value={v.representant_nom} onChange={(e) => maj({ representant_nom: e.target.value })} />
                    <Saisie id="r-prenom" libelle="Votre prénom" obligatoire autoComplete="given-name" value={v.representant_prenom} onChange={(e) => maj({ representant_prenom: e.target.value })} />
                  </div>
                  <div>
                    <p className="block text-sm font-bold text-black">Vous êtes<span className="ml-0.5 text-[#F16E00]">*</span></p>
                    <div className="mt-1 flex flex-wrap gap-2" role="radiogroup" aria-label="Lien avec l'enfant">
                      {liens.map((l) => (
                        <button
                          key={l}
                          type="button"
                          role="radio"
                          aria-checked={v.representant_lien === l}
                          onClick={() => maj({ representant_lien: l })}
                          className={`border-2 px-3 py-2 text-sm font-bold transition-colors ${v.representant_lien === l ? "border-black bg-black text-white" : "border-neutral-300 text-black hover:border-neutral-500"}`}
                        >
                          {l}
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              )}

              <div className="grid gap-3 sm:grid-cols-2">
                <Saisie id="tel" libelle={majeur ? "Téléphone" : "Votre téléphone"} obligatoire type="tel" inputMode="tel" autoComplete="tel" value={v.telephone} onChange={(e) => maj({ telephone: e.target.value })} />
                <Saisie id="email" libelle={majeur ? "E-mail" : "Votre e-mail"} aide="Pour recevoir une copie de l'autorisation." type="email" autoComplete="email" value={v.email} onChange={(e) => maj({ email: e.target.value })} />
              </div>
              <Saisie id="adresse" libelle="Adresse" autoComplete="street-address" value={v.adresse} onChange={(e) => maj({ adresse: e.target.value })} />
            </Bloc>

            {/* 3. Ce qui est autorisé */}
            <Bloc numero="3" titre="Ce que vous autorisez">
              <p className="text-sm text-neutral-600">Cochez ce que vous acceptez. Rien n&apos;est coché d&apos;avance.</p>
              <div className="grid grid-cols-3 gap-2">
                {AUTORISATIONS.map(({ cle, libelle, aide, Icon }) => {
                  const actif = v[cle];
                  return (
                    <button
                      key={cle}
                      type="button"
                      role="checkbox"
                      aria-checked={actif}
                      onClick={() => maj({ [cle]: !actif })}
                      className={`relative flex flex-col items-center gap-1 border-2 px-2 py-4 text-center transition-colors ${actif ? "border-black bg-[#FF7900] text-black" : "border-neutral-300 bg-white text-black hover:border-neutral-500"}`}
                    >
                      {actif && <Check className="absolute right-1.5 top-1.5 h-4 w-4" strokeWidth={3} aria-hidden="true" />}
                      <Icon className="h-6 w-6" aria-hidden="true" />
                      <span className="text-sm font-bold">{libelle}</span>
                      {aide && <span className={`text-[11px] leading-tight ${actif ? "text-black/70" : "text-neutral-500"}`}>{aide}</span>}
                    </button>
                  );
                })}
              </div>

              <div className="border border-neutral-300">
                <div className="space-y-1.5 bg-neutral-100 px-4 py-3 text-sm text-neutral-800">
                  <p className="flex items-center gap-2 font-bold text-black"><ShieldCheck className="h-4 w-4 text-[#F16E00]" aria-hidden="true" /> En bref</p>
                  <ul className="list-disc space-y-0.5 pl-5">
                    <li>Pour présenter et promouvoir les activités de l&apos;Orange Digital Center (réseaux sociaux, site, presse, rapports).</li>
                    <li>Gratuit, pendant cinq ans. Aucune vente de {majeur ? "votre image" : "l'image de votre enfant"}.</li>
                    <li>Rien qui puisse porter atteinte à la dignité ou à la réputation.</li>
                    <li>Vous pouvez retirer votre accord à tout moment pour l&apos;avenir.</li>
                  </ul>
                </div>
                <button type="button" onClick={ouvrirTexte} aria-expanded={texteOuvert} className="flex w-full items-center justify-between px-4 py-3 text-sm font-bold text-black hover:bg-neutral-50">
                  Lire le texte complet de l&apos;autorisation
                  <ChevronDown className={`h-4 w-4 transition-transform ${texteOuvert ? "rotate-180" : ""}`} aria-hidden="true" />
                </button>
                {texteOuvert && (
                  <div className="max-h-80 space-y-2 overflow-y-auto border-t border-neutral-300 px-4 py-3 text-sm leading-relaxed text-neutral-800">
                    {!texte ? (
                      <p className="flex items-center gap-2 text-neutral-500"><Loader2 className="h-4 w-4 animate-spin" /> Chargement du texte…</p>
                    ) : texte.blocs.map((b, i) => (
                      b.type === "intertitre"
                        ? <h3 key={i} className="pt-1 font-bold text-black">{b.texte}</h3>
                        : <p key={i} className={b.type === "puce" ? "pl-4 -indent-3" : ""}>{b.type === "puce" ? "– " : ""}{b.texte}</p>
                    ))}
                  </div>
                )}
              </div>

              <label className="flex cursor-pointer items-start gap-3 border-2 border-neutral-300 px-4 py-3 has-[:checked]:border-black has-[:checked]:bg-[#FFF6EE]">
                <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-[#FF7900]" checked={v.accepte} onChange={(e) => maj({ accepte: e.target.checked })} />
                <span className="text-sm font-semibold text-black">
                  J&apos;ai lu l&apos;autorisation et je l&apos;accepte{majeur ? "" : " pour mon enfant"}.
                </span>
              </label>
            </Bloc>

            {/* 4. Signature */}
            <Bloc numero="4" titre="Signature">
              <div className="grid gap-3 sm:grid-cols-2">
                <Saisie id="fait-a" libelle="Fait à" obligatoire placeholder="Ex. Dakar" value={v.fait_a} onChange={(e) => maj({ fait_a: e.target.value })} />
                <div>
                  <p className="block text-sm font-bold text-black">Le</p>
                  <p className="mt-1 border-2 border-transparent py-2.5 text-base text-black">{new Date().toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" })}</p>
                </div>
              </div>
              <div>
                <p className="mb-1 text-sm font-bold text-black">
                  {majeur ? "Votre signature" : "Signature du parent ou tuteur"}<span className="ml-0.5 text-[#F16E00]">*</span>
                </p>
                <SignaturePad ref={signature} onChange={(ok) => { setSigne(ok); if (ok) setErreur(""); }} />
              </div>

              {erreur && (
                <p className="flex items-start gap-2 border-l-4 border-red-700 bg-red-50 px-3 py-2 text-sm font-semibold text-red-800" role="alert">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /> {erreur}
                </p>
              )}

              <button
                type="submit"
                disabled={envoi}
                className="flex w-full items-center justify-center gap-2 bg-[#FF7900] px-5 py-4 text-base font-bold text-black transition-colors hover:bg-black hover:text-white disabled:opacity-60"
              >
                {envoi ? <><Loader2 className="h-5 w-5 animate-spin" /> Enregistrement…</> : "Signer et envoyer"}
              </button>
              <p className="text-center text-xs text-neutral-500">
                En signant, vous recevez une autorisation en PDF, à votre nom, avec la date et l&apos;heure de la signature.
              </p>
            </Bloc>
          </form>
        )}
      </main>
    </div>
  );
}
