import { useEffect, useState } from "react";
import { Outlet, useLocation } from "react-router-dom";
import TopNav from "./TopNav";
import OnboardingTour from "../components/OnboardingTour";
import CommandPalette from "../components/ui/CommandPalette";
import { useAuth } from "../auth/useAuth";
import { appliquerMeta, PAGES } from "../seo/meta";
import { IDENTITE } from "../config/identite";
import ErreurPage from "../components/ErreurPage";

export default function Layout() {
  const { isAdmin, isTeamOdc } = useAuth();
  const [searchOpen, setSearchOpen] = useState(false);
  const location = useLocation();
  const isXalette = location.pathname.startsWith("/cm-xalette");

  /* Le titre de l'en-tete etait derive du chemin d'URL : une application en
     francais affichait donc "Activities" et "Dashboard". Les libelles sont
     desormais explicites, et les sous-routes retombent sur leur section. */
  const PAGE_TITLES = [
    ["/cm-xalette", "XALLETTE SPACE"],
    ["/goto27", "GOTO27"],
    ["/mbootay", "Mbootay"],
    ["/activities", "Activités"],
    ["/dashboard", "Tableau de bord"],
    ["/participants", "Participants"],
    ["/profil", "Profil"],
    ["/partenaires", "Partenaires"],
    ["/dispositifs", "Dispositifs"],
    ["/modeles-attestation", "Modèles d'attestation"],
    ["/campagnes", "Campagnes"],
    ["/utilisateurs", "Utilisateurs"],
    ["/formulaires", "Formulaires"],
    ["/droits-image", "Droit à l'image"],
    ["/vote", "Vote / Jury"],
    ["/fiabilite", "Fiabilité"],
    ["/audit", "Journaux d'audit"],
    ["/rapport-mensuel", "Rapport mensuel"],
    ["/budget", "Budget"],
    ["/audience", "Audience du site"],
  ];

  const currentPageName =
    PAGE_TITLES.find(([prefix]) => location.pathname.startsWith(prefix))?.[1] ||
    location.pathname.replace("/", "");

  /* Deux choses d'un coup, pour tout l'espace de travail.

     L'onglet porte enfin le nom de l'écran ouvert. Toutes les pages du site
     s'annonçaient « Inside ODC » : avec six onglets ouverts — et c'est le
     quotidien ici — aucun n'était reconnaissable, et un favori ne disait rien
     de ce qu'il rouvrait.

     Et « noindex » : rien de ce qui vit derrière une connexion n'a sa place
     dans un moteur de recherche. robots.txt le dit déjà, mais un robot qui
     arrive par un lien n'est pas tenu de l'avoir lu, alors que la balise
     voyage avec la page. */
  useEffect(() => {
    appliquerMeta({
      ...PAGES.prive,
      titre: currentPageName
        ? `${currentPageName} — ${IDENTITE.nomCourt}`
        : PAGES.prive.titre,
    });
  }, [currentPageName]);

  /* Ctrl/Cmd + K depuis n'importe ou, sauf quand on est deja en train de
     saisir du texte ailleurs. La touche « / » ouvre aussi la recherche, comme
     dans la plupart des outils de ce type. */
  useEffect(() => {
    const onKeyDown = (e) => {
      const tag = e.target?.tagName;
      const typing =
        tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || e.target?.isContentEditable;

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen(true);
      } else if (e.key === "/" && !typing) {
        e.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  /* La charte Orange (index.css, « .charte-orange ») vaut pour tout
     l'espace de travail, sauf Xallette Space, qui a son propre univers.
     Elle est posée sur <body> et non sur ce conteneur : les fenêtres
     (modales, menus) sont rendues hors de la page, directement dans <body>,
     et doivent la recevoir aussi. */
  const charte = !location.pathname.startsWith("/cm-xalette");
  useEffect(() => {
    document.body.classList.toggle("charte-orange", charte);
    return () => document.body.classList.remove("charte-orange");
  }, [charte]);

  return (
    <div className="min-h-screen">
      <OnboardingTour />

      <CommandPalette
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        isAdmin={isAdmin}
        isTeamOdc={isTeamOdc}
      />
      {/* Toute la navigation tient dans la barre du haut : plus de barre
          latérale (layout/TopNav.jsx). */}
      <TopNav onOpenSearch={() => setSearchOpen(true)} />

      <div>
        <main className={isXalette ? "app-main app-main-xalette" : "app-main"}>
          <div key={location.pathname} className="anim-page-enter">
            {/* Une erreur dans une page reste dans la page : le menu et
                l'en-tête restent utilisables, et l'écran dit ce qui s'est
                passé au lieu de rester blanc. */}
            <ErreurPage cle={location.pathname}>
              <Outlet />
            </ErreurPage>
          </div>
        </main>
      </div>
    </div>
  );
}
