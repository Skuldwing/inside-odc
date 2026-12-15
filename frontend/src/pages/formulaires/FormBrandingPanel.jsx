import { useRef, useState } from "react";
import { Upload, Image as ImageIcon, X, Loader2, Link2 } from "lucide-react";

/* Une image téléversée telle quelle pèse souvent plusieurs mégaoctets. Elle
   alourdissait chaque ouverture du formulaire, WhatsApp renonçait à l'afficher
   en miniature, et au-delà d'un mégaoctet le formulaire ne s'enregistrait même
   plus. On la ramène à une largeur raisonnable, en JPEG — ou en PNG pour un
   logo, qui a souvent un fond transparent — et l'on resserre jusqu'à passer
   sous un plafond. Un GIF, ou une image déjà légère, passe telle quelle. */
/* Image et logo réunis doivent tenir sous la limite d'1 Mo du serveur. */
export const PLAFOND_IMAGE = 450 * 1024;
export const PLAFOND_LOGO = 180 * 1024;

export async function imageAllegee(file, largeurMax = 1200, qualite = 0.82, format = "image/jpeg", plafond = PLAFOND_IMAGE) {
  const brute = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
  if (file.type === "image/gif" || brute.length <= Math.min(plafond, 200 * 1024)) return brute;
  try {
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = reject;
      i.src = brute;
    });
    let largeur = Math.min(largeurMax, img.naturalWidth);
    let q = qualite;
    let sortie = brute;
    for (let essai = 0; essai < 5; essai += 1) {
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(largeur);
      canvas.height = Math.round((img.naturalHeight * largeur) / img.naturalWidth);
      const ctx = canvas.getContext("2d");
      if (format === "image/jpeg") {
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      sortie = canvas.toDataURL(format, q);
      if (sortie.length <= plafond) break;
      if (format === "image/jpeg" && q > 0.6) q -= 0.12;
      else largeur *= 0.8;
    }
    return sortie.length < brute.length ? sortie : brute;
  } catch {
    return brute;
  }
}

const PRESET_COLORS = [
  "#0f766e", "#0369a1", "#7c3aed", "#db2777",
  "#DE6A00", "#16a34a", "#ca8a04", "#374151",
];

/* Comment l'image se pose sur le formulaire. */
const MODES_IMAGE = [
  { value: "bandeau", label: "Bandeau", aide: "En tête du formulaire, recadrée en bande." },
  { value: "affiche", label: "Affiche", aide: "Entière, au-dessus du formulaire — pour un visuel à lire en entier." },
  { value: "fond", label: "Fond de scène", aide: "Derrière le formulaire, sur toute la page." },
];

/* Téléverser d'abord ; coller un lien reste possible, en second. */
function ChampImage({ id, libelle, valeur, onChange, largeurMax, format, plafond, aide }) {
  const entree = useRef(null);
  const [enCours, setEnCours] = useState(false);
  const [lien, setLien] = useState(false);
  const estLien = /^https?:\/\//i.test(valeur || "");

  const choisir = async (file) => {
    if (!file || !file.type.startsWith("image/")) return;
    setEnCours(true);
    try {
      onChange(await imageAllegee(file, largeurMax, 0.82, format, plafond));
    } finally {
      setEnCours(false);
    }
  };

  return (
    <div>
      <label htmlFor={id} className="text-xs font-bold text-slate-700 dark:text-slate-300">{libelle}</label>
      {valeur ? (
        <div
          data-depot-image
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => { e.preventDefault(); choisir(e.dataTransfer.files?.[0]); }}
          className="mt-1 flex items-center gap-3 rounded-xl border border-slate-200 p-2"
        >
          <img src={valeur} alt="" className="h-14 w-20 shrink-0 rounded-lg bg-slate-50 object-contain" />
          <div className="min-w-0 flex-1 text-xs text-slate-500">
            {enCours
              ? <span className="inline-flex items-center gap-1.5 font-semibold text-orange-700"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Préparation de la nouvelle image…</span>
              : estLien
                ? <span className="block truncate">{valeur}</span>
                : <span>Image téléversée · {Math.round((valeur.length * 3) / 4 / 1024)} Ko<span className="block text-slate-400">Glissez une autre image ici pour la remplacer.</span></span>}
          </div>
          <button type="button" onClick={() => entree.current?.click()} className="text-xs font-medium text-orange-700 hover:underline">
            Remplacer
          </button>
          <button type="button" onClick={() => onChange("")} className="icon-btn h-7 w-7" aria-label={`Retirer ${libelle.toLowerCase()}`}>
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => entree.current?.click()}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => { e.preventDefault(); choisir(e.dataTransfer.files?.[0]); }}
          className="mt-1 flex w-full flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 px-3 py-4 text-xs text-slate-600 transition hover:border-orange-300 hover:bg-orange-50/40"
        >
          {enCours ? <Loader2 className="h-5 w-5 animate-spin text-orange-500" /> : <Upload className="h-5 w-5 text-orange-500" />}
          <span className="font-semibold text-slate-700">{enCours ? "Préparation de l'image…" : "Téléverser une image"}</span>
          <span className="text-slate-500">{aide}</span>
        </button>
      )}
      <input
        id={id}
        ref={entree}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; choisir(f); }}
      />
      {!valeur && (
        lien ? (
          <input
            className="input mt-2 text-sm"
            placeholder="https://…"
            autoFocus
            onBlur={(e) => { if (e.target.value.trim()) onChange(e.target.value.trim()); else setLien(false); }}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } }}
          />
        ) : (
          <button type="button" onClick={() => setLien(true)} className="mt-1.5 inline-flex items-center gap-1 text-xs text-slate-500 hover:text-orange-700">
            <Link2 className="h-3 w-3" /> ou coller un lien
          </button>
        )
      )}
    </div>
  );
}

/* Un croquis de chaque mise en page : on voit où l'image se pose avant de
   la choisir. */
function Croquis({ mode, actif }) {
  const trait = actif ? "#000000" : "#a3a3a3";
  const image = actif ? "#FF7900" : "#d4d4d4";
  return (
    <svg viewBox="0 0 60 40" className="h-10 w-full" aria-hidden="true">
      {mode === "fond" && <rect x="0" y="0" width="60" height="40" fill={image} />}
      <rect x="16" y="4" width="28" height="32" fill="#ffffff" stroke={trait} strokeWidth="1.5" />
      {mode === "bandeau" && <rect x="16" y="4" width="28" height="8" fill={image} />}
      {mode === "affiche" && <rect x="16" y="4" width="28" height="16" fill={image} />}
      <rect x="20" y={mode === "affiche" ? 23 : mode === "bandeau" ? 16 : 9} width="14" height="2.5" fill={trait} />
      <rect x="20" y={mode === "affiche" ? 28 : mode === "bandeau" ? 22 : 15} width="20" height="2" fill="#d4d4d4" />
    </svg>
  );
}

function Carte({ numero, titre, aide, children }) {
  return (
    <section className="space-y-3 border border-slate-300 bg-white p-4 dark:border-slate-700 dark:bg-slate-900">
      <div className="flex items-start gap-3">
        {numero && <span className="flex h-6 w-6 shrink-0 items-center justify-center bg-black text-xs font-bold text-white">{numero}</span>}
        <div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">{titre}</h3>
          {aide && <p className="mt-0.5 text-xs text-slate-500">{aide}</p>}
        </div>
      </div>
      {children}
    </section>
  );
}

export default function FormBrandingPanel({ settings, title, description, onChange }) {
  /* Chaque changement s'applique aux réglages du moment, et non à ceux
     de l'affichage où il a commencé : une image se prépare pendant une à
     trois secondes, et ce qu'on change entre-temps (le mode d'affichage,
     l'autre image) ne doit pas être écrasé à son arrivée. */
  const set = (patch) => onChange((actuels) => ({ ...actuels, ...patch }));
  const mode = settings?.image_mode || "bandeau";
  const couleur = settings?.primary_color || "#0f766e";
  const image = settings?.header_image_url;
  const nomImage = { fond: "Image du fond de scène", affiche: "Affiche", bandeau: "Image du bandeau" }[mode];

  return (
    <div className="space-y-4">
      {/* Le fond (ou l'image principale) et le logo sont deux réglages
          séparés, dans deux cadres distincts. Ils se suivaient dans un même
          bloc, le choix « Fond de scène » posé juste au-dessus du logo : une
          nouvelle image de fond finissait dans le logo, et l'ancien fond
          restait en place. */}
      <Carte
        numero="1"
        titre="Fond de scène ou image principale"
        aide="Choisissez d'abord où l'image se place, puis l'image elle-même."
      >
        <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Place de l'image">
          {MODES_IMAGE.map((m) => (
            <button
              key={m.value}
              type="button"
              role="radio"
              aria-checked={mode === m.value}
              onClick={() => set({ image_mode: m.value })}
              className={`border-2 p-2 text-center text-xs font-bold transition-colors ${
                mode === m.value ? "border-black bg-orange-50 text-black dark:border-white dark:bg-slate-800 dark:text-white" : "border-slate-300 text-slate-600 hover:border-slate-500 dark:border-slate-600 dark:text-slate-300"
              }`}
            >
              <Croquis mode={m.value} actif={mode === m.value} />
              <span className="mt-1 block">{m.label}</span>
            </button>
          ))}
        </div>
        <p className="text-xs text-slate-500">{MODES_IMAGE.find((m) => m.value === mode)?.aide}</p>
        <ChampImage
          id="image-formulaire"
          libelle={nomImage}
          valeur={image}
          onChange={(v) => set({ header_image_url: v })}
          largeurMax={mode === "fond" ? 1600 : 1200}
          format="image/jpeg"
          plafond={PLAFOND_IMAGE}
          aide="Visuel de l'événement, photo, affiche… (JPEG, PNG)"
        />
      </Carte>

      <Carte
        numero="2"
        titre="Logo"
        aide="Un petit visuel au-dessus du titre, dans le cadre blanc — un logo de partenaire par exemple. Ce n'est pas le fond : pour changer le fond, utilisez le cadre 1."
      >
        <ChampImage
          id="logo-formulaire"
          libelle="Logo"
          valeur={settings?.logo_url}
          onChange={(v) => set({ logo_url: v })}
          largeurMax={600}
          format="image/png"
          plafond={PLAFOND_LOGO}
          aide="PNG avec fond transparent de préférence"
        />
      </Carte>

      <Carte numero="3" titre="Couleur et bouton">
        <div>
          <p className="text-xs font-bold text-slate-700 dark:text-slate-300">Couleur principale</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {PRESET_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                className={`h-7 w-7 border-2 transition-transform hover:scale-110 ${settings?.primary_color === c ? "scale-110 border-black dark:border-white" : "border-transparent"}`}
                style={{ backgroundColor: c }}
                onClick={() => set({ primary_color: c })}
                title={c}
                aria-label={`Couleur ${c}`}
              />
            ))}
            <input
              type="color"
              className="h-7 w-7 cursor-pointer border border-slate-300 p-0.5"
              value={couleur}
              onChange={(e) => set({ primary_color: e.target.value })}
              title="Couleur personnalisée"
            />
            <span className="font-mono text-xs text-slate-500">{couleur}</span>
          </div>
        </div>
        <div>
          <label htmlFor="texte-bouton" className="text-xs font-bold text-slate-700 dark:text-slate-300">Texte du bouton d&apos;envoi</label>
          <input id="texte-bouton" className="input mt-1 text-sm" value={settings?.submit_label || ""}
            placeholder="Envoyer" onChange={(e) => set({ submit_label: e.target.value })} />
        </div>
      </Carte>

      {/* Aperçu */}
      <section className="border border-slate-300 bg-white p-4 dark:border-slate-700 dark:bg-slate-900">
        <p className="mb-3 inline-flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
          <ImageIcon className="h-4 w-4 text-orange-500" /> Aperçu
        </p>
        <div
          className="police-formulaire overflow-hidden border border-slate-200 bg-slate-100 bg-cover bg-center"
          style={image && mode === "fond" ? { backgroundImage: `url("${image}")`, padding: "18px" } : { padding: "18px" }}
        >
          <div className="mx-auto max-w-sm overflow-hidden bg-white shadow">
            <div className="h-1.5" style={{ backgroundColor: couleur }} />
            {image && mode === "bandeau" && <img src={image} alt="" className="h-20 w-full object-cover" />}
            {image && mode === "affiche" && <img src={image} alt="" className="block h-auto w-full" />}
            <div className="space-y-2 p-4">
              {settings?.logo_url && (
                <div className="flex items-center gap-2">
                  <img src={settings.logo_url} alt="Logo" className="h-8 object-contain" />
                  <span className="bg-black px-1.5 py-0.5 text-[10px] font-bold uppercase text-white">Logo</span>
                </div>
              )}
              <p className="text-sm font-bold text-slate-900">{title || "Titre du formulaire"}</p>
              <p className="line-clamp-2 text-xs text-slate-500">{String(description || "Description du formulaire").replace(/<[^>]+>/g, " ")}</p>
              <div className="w-full py-2 text-center text-sm font-bold" style={{ backgroundColor: couleur, color: "#ffffff" }}>
                {settings?.submit_label || "Envoyer"}
              </div>
            </div>
          </div>
        </div>
        <p className="mt-2 text-xs text-slate-500">
          {image && mode === "fond" ? "Le fond de scène occupe toute la page, derrière le cadre blanc." : !image ? "Aucune image principale : la page garde un fond uni." : ""}
        </p>
      </section>
    </div>
  );
}
