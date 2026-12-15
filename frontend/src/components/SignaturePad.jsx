import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { Eraser } from "lucide-react";

/**
 * Un cadre où l'on signe, au doigt ou à la souris.
 *
 * Les événements « pointer » couvrent le doigt, le stylet et la souris d'un
 * même code. `touch-action: none` empêche la page de défiler pendant qu'on
 * signe sur un téléphone — sans cela, le premier trait faisait remonter
 * l'écran.
 *
 * Le dessin se fait à la résolution de l'écran (net sur un téléphone), mais
 * l'image rendue a une taille fixe, 900 × 270, sur fond blanc : assez pour
 * le PDF, assez léger pour l'envoi.
 *
 * `ref.current.image()` rend l'image PNG (data URL), ou null si le cadre ne
 * contient pas une vraie signature — un point ou un trait de quelques
 * pixels ne compte pas.
 */
const LARGEUR_EXPORT = 900;
const HAUTEUR_EXPORT = 270;
const LONGUEUR_MIN = 120;

const SignaturePad = forwardRef(function SignaturePad({ onChange, hauteur = 190, libelle = "Signez dans le cadre" }, ref) {
  const toile = useRef(null);
  const traits = useRef([]);
  const enCours = useRef(null);
  const [vide, setVide] = useState(true);

  const longueurTotale = () =>
    traits.current.reduce((total, t) => {
      let l = 0;
      for (let i = 1; i < t.length; i += 1) l += Math.hypot(t[i].x - t[i - 1].x, t[i].y - t[i - 1].y);
      return total + l;
    }, 0);

  const redessiner = () => {
    const c = toile.current;
    if (!c) return;
    const ctx = c.getContext("2d");
    const ratio = c.width / c.clientWidth || 1;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    dessinerTraits(ctx, traits.current);
  };

  /* La toile suit sa largeur à l'écran (rotation du téléphone, fenêtre
     redimensionnée), et redessine ce qui était déjà signé. */
  useEffect(() => {
    const c = toile.current;
    if (!c) return undefined;
    const ajuster = () => {
      const ratio = Math.min(window.devicePixelRatio || 1, 3);
      const largeur = c.clientWidth;
      c.width = Math.round(largeur * ratio);
      c.height = Math.round(hauteur * ratio);
      redessiner();
    };
    ajuster();
    const obs = new ResizeObserver(ajuster);
    obs.observe(c);
    return () => obs.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hauteur]);

  const point = (e) => {
    const r = toile.current.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const commencer = (e) => {
    e.preventDefault();
    toile.current.setPointerCapture?.(e.pointerId);
    enCours.current = [point(e)];
    traits.current.push(enCours.current);
    redessiner();
  };
  const continuer = (e) => {
    if (!enCours.current) return;
    e.preventDefault();
    enCours.current.push(point(e));
    redessiner();
  };
  const finir = () => {
    if (!enCours.current) return;
    enCours.current = null;
    const signe = longueurTotale() >= LONGUEUR_MIN;
    setVide(!signe);
    onChange?.(signe);
  };

  const effacer = () => {
    traits.current = [];
    enCours.current = null;
    redessiner();
    setVide(true);
    onChange?.(false);
  };

  useImperativeHandle(ref, () => ({
    effacer,
    image: () => {
      if (longueurTotale() < LONGUEUR_MIN) return null;
      const c = toile.current;
      const sortie = document.createElement("canvas");
      sortie.width = LARGEUR_EXPORT;
      sortie.height = HAUTEUR_EXPORT;
      const ctx = sortie.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, sortie.width, sortie.height);
      /* Une seule échelle, qui fait tenir le cadre entier dans l'image :
         sur un téléphone étroit, une échelle tirée de la largeur seule
         coupait le haut et le bas de la signature. */
      const echelle = Math.min(LARGEUR_EXPORT / c.clientWidth, HAUTEUR_EXPORT / hauteur);
      ctx.setTransform(echelle, 0, 0, echelle, (LARGEUR_EXPORT - c.clientWidth * echelle) / 2, (HAUTEUR_EXPORT - hauteur * echelle) / 2);
      dessinerTraits(ctx, traits.current);
      return sortie.toDataURL("image/png");
    },
  }));

  return (
    <div>
      <div className="relative border-2 border-black bg-white">
        <canvas
          ref={toile}
          role="img"
          aria-label={libelle}
          className="block w-full cursor-crosshair"
          style={{ height: hauteur, touchAction: "none" }}
          onPointerDown={commencer}
          onPointerMove={continuer}
          onPointerUp={finir}
          onPointerCancel={finir}
          onPointerLeave={finir}
        />
        {vide && (
          <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm font-semibold text-neutral-400">
            {libelle}
          </span>
        )}
        <span className="pointer-events-none absolute bottom-8 left-6 right-6 border-b border-dashed border-neutral-300" aria-hidden="true" />
      </div>
      <div className="mt-1.5 flex items-center justify-between text-xs text-neutral-500">
        <span>{vide ? "Au doigt sur un téléphone, à la souris sur un ordinateur." : "Signature enregistrée dans le cadre."}</span>
        <button type="button" onClick={effacer} className="inline-flex items-center gap-1 font-bold text-neutral-800 hover:text-[#F16E00]">
          <Eraser className="h-3.5 w-3.5" aria-hidden="true" /> Effacer
        </button>
      </div>
    </div>
  );
});

function dessinerTraits(ctx, traits) {
  ctx.strokeStyle = "#0b1f4d";
  ctx.lineWidth = 2.4;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const t of traits) {
    if (!t.length) continue;
    ctx.beginPath();
    ctx.moveTo(t[0].x, t[0].y);
    if (t.length === 1) {
      ctx.lineTo(t[0].x + 0.1, t[0].y + 0.1);
    } else {
      for (let i = 1; i < t.length - 1; i += 1) {
        const mx = (t[i].x + t[i + 1].x) / 2;
        const my = (t[i].y + t[i + 1].y) / 2;
        ctx.quadraticCurveTo(t[i].x, t[i].y, mx, my);
      }
      ctx.lineTo(t[t.length - 1].x, t[t.length - 1].y);
    }
    ctx.stroke();
  }
}

export default SignaturePad;
