import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Check, Download, RotateCcw, AlertCircle, CalendarDays, MapPin, Loader2 } from "lucide-react";
import SignaturePad from "../components/SignaturePad";

/**
 * Autorisation de droit à l'image — la page publique.
 *
 * Les champs sont ceux de la lettre d'autorisation, et eux seuls : nom et
 * prénom, adresse complète, numéro de téléphone, « Fait à », la date et la
 * signature. Comme la lettre, l'autorisation couvre ensemble la photo, la
 * vidéo et la voix.
 *
 * L'événement est fixé par l'organisateur, dans le lien du QR code : il ne
 * se choisit pas ici. Trois cas :
 *   — /droit-image : autorisation générique, pour les activités et
 *     événements de l'ODC en général ;
 *   — ?activite=ID : une activité de la plateforme ;
 *   — ?evenement=Nom&date=AAAA-MM-JJ&lieu=… : un événement écrit à la main.
 *
 * « C'est pour qui ? » : pour soi-même, ou pour quelqu'un d'autre que l'on
 * représente légalement (son enfant mineur, par exemple), qui ne signe
 * alors pas lui-même.
 *
 * Pensée pour un téléphone tenu d'une main à l'entrée d'une salle, et pour
 * une tablette posée à l'accueil : après l'envoi, « Nouvelle autorisation »
 * repart d'un formulaire vide en gardant l'événement.
 */

function apiBase() {
  return import.meta.env.VITE_API_URL || "http://localhost:3000";
}

async function lire(url, options) {
  let res;
  try {
    res = await fetch(`${apiBase()}${url}`, options);
  } catch {
    const e = new Error("Le service ne répond pas. Réessayez dans un instant.");
    e.status = 0;
    throw e;
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = new Error(data?.error || "Le service ne répond pas. Réessayez dans un instant.");
    e.status = res.status;
    throw e;
  }
  return data;
}

function dateLongue(iso) {
  if (!iso) return "";
  const d = new Date(`${String(iso).slice(0, 10)}T12:00:00`);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
}

const VIDE = {
  majeur: true,
  nom: "", prenom: "", adresse: "", telephone: "",
  representant_nom: "", representant_prenom: "", representant_lien: "",
  fait_a: "",
};

const LIENS = ["Mère", "Père", "Tuteur ou tutrice légal(e)", "Autre représentant(e) légal(e)"];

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

function Saisie({ id, libelle, ...props }) {
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-bold text-black">
        {libelle}<span className="ml-0.5 text-[#F16E00]" aria-hidden="true">*</span>
      </label>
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
  const evenementParam = (params.get("evenement") || "").trim().slice(0, 200);
  const dateParam = /^\d{4}-\d{2}-\d{2}$/.test(params.get("date") || "") ? params.get("date") : null;
  const lieuParam = (params.get("lieu") || "").trim().slice(0, 120);

  const [chargement, setChargement] = useState(Boolean(activiteParam));
  /* L'événement fixé par le lien : { type, titre, date, lieu, id }. */
  const [evenement, setEvenement] = useState(() => {
    if (activiteParam) return null;
    if (evenementParam) return { type: "ecrit", titre: evenementParam, date: dateParam, lieu: lieuParam };
    return { type: "generique", titre: "Activités et événements de l’Orange Digital Center" };
  });
  const [lienInvalide, setLienInvalide] = useState(false);
  const [v, setV] = useState(VIDE);
  const [texte, setTexte] = useState(null);
  /* Le service d'enregistrement ne répond pas (serveur indisponible ou pas
     encore à jour) : on le dit, on réessaie tout seul, et l'on ne laisse
     pas signer — la signature serait perdue. */
  const [indisponible, setIndisponible] = useState(false);
  const [essai, setEssai] = useState(0);
  const [signe, setSigne] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState("");
  const [resultat, setResultat] = useState(null);
  const signature = useRef(null);
  const haut = useRef(null);

  useEffect(() => {
    document.title = "Autorisation de droit à l'image — Orange Digital Center";
    if (!activiteParam) return;
    lire(`/droit-image/public/evenements/${activiteParam}`)
      .then((e) => setEvenement({ type: "activite", id: e.id, titre: e.titre, date: e.date, lieu: e.lieu }))
      /* « Lien invalide » seulement si ce service-là répond que l'activité
         n'existe pas. Une panne, ou un serveur qui ne connaît pas encore
         cette adresse (« Route introuvable »), n'est pas un lien invalide. */
      .catch((e) => (e.status === 404 && e.message === "Événement introuvable" ? setLienInvalide(true) : setIndisponible(true)))
      .finally(() => setChargement(false));
  }, [activiteParam]);

  /* Ce qui part au serveur pour désigner l'événement. */
  const champsEvenement = () => {
    if (!evenement) return {};
    if (evenement.type === "generique") return { generique: true };
    if (evenement.type === "activite") return { activity_id: evenement.id };
    return { evenement: [evenement.titre, evenement.lieu].filter(Boolean).join(", "), evenement_date: evenement.date };
  };
  const generique = evenement?.type === "generique";
  const pourMoi = v.majeur;

  /* Le texte de l'autorisation, affiché en entier et rempli avec ce qui est
     saisi, comme la lettre qu'on lit avant de signer. */
  useEffect(() => {
    if (!evenement || lienInvalide) return undefined;
    const t = setTimeout(() => {
      lire("/droit-image/public/texte", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          majeur: v.majeur, nom: v.nom, prenom: v.prenom,
          representant_nom: v.representant_nom, representant_prenom: v.representant_prenom, representant_lien: v.representant_lien,
          ...champsEvenement(),
        }),
      }).then((t) => { setTexte(t); setIndisponible(false); }).catch(() => setIndisponible(true));
    }, 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [evenement, lienInvalide, essai, v.majeur, v.nom, v.prenom, v.representant_nom, v.representant_prenom, v.representant_lien]);

  /* Tant que le service ne répond pas, on réessaie toutes les vingt
     secondes, sans que la personne ait à recharger la page. */
  useEffect(() => {
    if (!indisponible) return undefined;
    const t = setInterval(() => {
      setEssai((n) => n + 1);
      if (activiteParam && !evenement) {
        lire(`/droit-image/public/evenements/${activiteParam}`)
          .then((e) => { setEvenement({ type: "activite", id: e.id, titre: e.titre, date: e.date, lieu: e.lieu }); setIndisponible(false); })
          .catch(() => {});
      }
    }, 20000);
    return () => clearInterval(t);
  }, [indisponible, activiteParam, evenement]);

  const maj = (patch) => setV((p) => ({ ...p, ...patch }));

  const manques = () => {
    const m = [];
    if (indisponible) return ["__indisponible__"];
    if (!evenement || lienInvalide) m.push("un lien valide (demandez un nouveau QR code à l'équipe)");
    if (!v.nom.trim() || !v.prenom.trim()) m.push(pourMoi ? "vos nom et prénom" : "les nom et prénom de la personne concernée");
    if (!pourMoi && (!v.representant_nom.trim() || !v.representant_prenom.trim())) m.push("vos nom et prénom");
    if (!pourMoi && !v.representant_lien) m.push("à quel titre vous la représentez");
    if (!v.adresse.trim()) m.push("l'adresse complète");
    if (v.telephone.replace(/\D/g, "").length < 7) m.push("un numéro de téléphone");
    if (!v.fait_a.trim()) m.push("le lieu (« Fait à »)");
    if (!signe) m.push("votre signature");
    return m;
  };

  const envoyer = async (e) => {
    e.preventDefault();
    setErreur("");
    const m = manques();
    if (m[0] === "__indisponible__") {
      setErreur("Le service d'enregistrement ne répond pas pour le moment : la signature ne peut pas être enregistrée. Réessayez dans quelques minutes.");
      return;
    }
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
        body: JSON.stringify({ ...v, ...champsEvenement(), signature: image }),
      });
      setResultat({ ...r, qui: pourMoi ? v.prenom.trim() : v.representant_prenom.trim() });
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
    setErreur("");
    setResultat(null);
    requestAnimationFrame(() => haut.current?.scrollIntoView({ block: "start" }));
  };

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
              L&apos;autorisation est enregistrée sous la référence <strong className="font-mono">{resultat.reference}</strong>.
            </p>
            <div className="mt-6 flex flex-col gap-2 sm:flex-row">
              <a
                href={`${apiBase()}/droit-image/public/${encodeURIComponent(resultat.reference)}/pdf?jeton=${encodeURIComponent(resultat.jeton)}`}
                className="inline-flex items-center justify-center gap-2 bg-[#FF7900] px-5 py-3 text-sm font-bold text-black hover:bg-black hover:text-white"
              >
                <Download className="h-4 w-4" aria-hidden="true" /> Télécharger l&apos;autorisation (PDF)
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
              Le lien de téléchargement reste valable sept jours. « Nouvelle autorisation » sert à faire signer une autre personne sur cet appareil.
            </p>
          </section>
        ) : (
          <form onSubmit={envoyer} className="space-y-3" noValidate>
            {indisponible && (
              <p className="flex items-start gap-2 border-l-4 border-red-700 bg-white px-5 py-3 text-sm font-semibold text-red-800 sm:px-7" role="alert">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                Le service d&apos;enregistrement ne répond pas pour le moment. Vous pourrez signer dès son retour : la page réessaie toute seule.
              </p>
            )}
            {/* 1. L'événement — fixé par le lien, il se lit, il ne se choisit pas. */}
            <Bloc numero="1" titre={generique ? "Pour quoi ?" : "L'événement"}>
              {chargement ? (
                <p className="flex items-center gap-2 text-sm text-neutral-500"><Loader2 className="h-4 w-4 animate-spin" /> Chargement…</p>
              ) : lienInvalide ? (
                <p className="flex items-start gap-2 border-l-4 border-red-700 bg-red-50 px-4 py-3 text-sm font-semibold text-red-800" role="alert">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  Ce lien ne correspond à aucun événement. Demandez un nouveau QR code à l&apos;équipe de l&apos;Orange Digital Center.
                </p>
              ) : !evenement ? (
                /* Lien d'activité, service en panne : l'activité se chargera
                   au prochain essai. */
                <p className="flex items-center gap-2 text-sm text-neutral-500">
                  <Loader2 className="h-4 w-4 animate-spin" /> En attente du service pour afficher l&apos;événement…
                </p>
              ) : (
                <div className="border-l-4 border-[#FF7900] bg-neutral-100 px-4 py-3">
                  <p className="font-bold text-black">{evenement.titre}</p>
                  {generique ? (
                    <p className="mt-0.5 text-sm text-neutral-600">
                      Une seule autorisation, valable pour les activités et événements de l&apos;Orange Digital Center pendant cinq ans.
                    </p>
                  ) : (
                    <p className="mt-0.5 flex flex-wrap gap-x-4 text-sm text-neutral-600">
                      {evenement.date && <span className="inline-flex items-center gap-1"><CalendarDays className="h-3.5 w-3.5" />{dateLongue(evenement.date)}</span>}
                      {evenement.lieu && <span className="inline-flex items-center gap-1"><MapPin className="h-3.5 w-3.5" />{evenement.lieu}</span>}
                    </p>
                  )}
                </div>
              )}
            </Bloc>

            {/* 2. C'est pour qui ? */}
            <Bloc numero="2" titre="C'est pour qui ?">
              <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="C'est pour qui ?">
                {[[true, "Moi-même"], [false, "Quelqu'un d'autre"]].map(([valeur, titre]) => (
                  <button
                    key={titre}
                    type="button"
                    role="radio"
                    aria-checked={pourMoi === valeur}
                    onClick={() => maj({ majeur: valeur })}
                    className={`border-2 px-4 py-3 text-center font-bold transition-colors ${pourMoi === valeur ? "border-black bg-[#FFF6EE] text-black" : "border-neutral-300 text-black hover:border-neutral-500"}`}
                  >
                    {titre}
                  </button>
                ))}
              </div>

              {!pourMoi && (
                <p className="bg-neutral-100 px-3 py-2 text-sm text-neutral-700">
                  Vous signez pour une personne que vous représentez légalement — votre enfant mineur, par exemple.
                </p>
              )}

              <div className="grid gap-3 sm:grid-cols-2">
                <Saisie id="nom" libelle={pourMoi ? "Nom" : "Nom de la personne concernée"} autoComplete={pourMoi ? "family-name" : "off"} value={v.nom} onChange={(e) => maj({ nom: e.target.value })} />
                <Saisie id="prenom" libelle={pourMoi ? "Prénom" : "Prénom de la personne concernée"} autoComplete={pourMoi ? "given-name" : "off"} value={v.prenom} onChange={(e) => maj({ prenom: e.target.value })} />
              </div>

              {!pourMoi && (
                <>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Saisie id="r-nom" libelle="Votre nom" autoComplete="family-name" value={v.representant_nom} onChange={(e) => maj({ representant_nom: e.target.value })} />
                    <Saisie id="r-prenom" libelle="Votre prénom" autoComplete="given-name" value={v.representant_prenom} onChange={(e) => maj({ representant_prenom: e.target.value })} />
                  </div>
                  <div>
                    <p className="block text-sm font-bold text-black">Vous êtes<span className="ml-0.5 text-[#F16E00]">*</span></p>
                    <div className="mt-1 flex flex-wrap gap-2" role="radiogroup" aria-label="Vous êtes">
                      {LIENS.map((l) => (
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

              <Saisie id="adresse" libelle="Adresse complète" autoComplete="street-address" value={v.adresse} onChange={(e) => maj({ adresse: e.target.value })} />
              <Saisie id="tel" libelle="Numéro de téléphone" type="tel" inputMode="tel" autoComplete="tel" value={v.telephone} onChange={(e) => maj({ telephone: e.target.value })} />
            </Bloc>

            {/* 3. Le texte de l'autorisation */}
            <Bloc numero="3" titre="L'autorisation">
              <div className="max-h-96 space-y-2 overflow-y-auto border border-neutral-300 bg-neutral-50 px-4 py-3 text-sm leading-relaxed text-neutral-800">
                {!texte ? (
                  indisponible ? (
                    <div className="space-y-2 text-neutral-700">
                      <p className="flex items-start gap-2 font-semibold text-red-800">
                        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                        Le texte n&apos;a pas pu être chargé : le service est momentanément indisponible.
                      </p>
                      <p>Nouvel essai automatique toutes les vingt secondes.</p>
                      <button type="button" onClick={() => setEssai((n) => n + 1)} className="border-2 border-black px-3 py-1.5 text-sm font-bold text-black hover:bg-black hover:text-white">
                        Réessayer maintenant
                      </button>
                    </div>
                  ) : (
                    <p className="flex items-center gap-2 text-neutral-500"><Loader2 className="h-4 w-4 animate-spin" /> Chargement du texte…</p>
                  )
                ) : texte.blocs.map((b, i) => (
                  b.type === "intertitre"
                    ? <h3 key={i} className="pt-1 font-bold text-black">{b.texte}</h3>
                    : <p key={i} className={b.type === "puce" ? "pl-4 -indent-3" : ""}>{b.type === "puce" ? "– " : ""}{b.texte}</p>
                ))}
              </div>
            </Bloc>

            {/* 4. Signature */}
            <Bloc numero="4" titre="Signature">
              <div className="grid gap-3 sm:grid-cols-2">
                <Saisie id="fait-a" libelle="Fait à" placeholder="Ex. Dakar" value={v.fait_a} onChange={(e) => maj({ fait_a: e.target.value })} />
                <div>
                  <p className="block text-sm font-bold text-black">Le</p>
                  <p className="mt-1 border-2 border-transparent py-2.5 text-base text-black">{new Date().toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" })}</p>
                </div>
              </div>
              <div>
                <p className="mb-1 text-sm font-bold text-black">
                  {pourMoi ? "Signature de la personne concernée" : "Votre signature (représentant légal)"}<span className="ml-0.5 text-[#F16E00]">*</span>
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
                disabled={envoi || indisponible}
                className="flex w-full items-center justify-center gap-2 bg-[#FF7900] px-5 py-4 text-base font-bold text-black transition-colors hover:bg-black hover:text-white disabled:opacity-60"
              >
                {envoi ? <><Loader2 className="h-5 w-5 animate-spin" /> Enregistrement…</> : "Signer et envoyer"}
              </button>
              <p className="text-center text-xs text-neutral-500">
                En signant, vous acceptez le texte de l&apos;autorisation ci-dessus. Vous recevez ensuite l&apos;autorisation en PDF.
              </p>
            </Bloc>
          </form>
        )}
      </main>
    </div>
  );
}
