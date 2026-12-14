import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import clsx from "clsx";
import {
  Calendar,
  ChevronDown,
  FileText,
  LogOut,
  Menu,
  Moon,
  Search,
  Sun,
  UserCog,
  UserRound,
  Users,
  X,
} from "lucide-react";
import { useAuth } from "../auth/useAuth";
import NotificationBell from "../components/NotificationBell";
import { Avatar, useTheme } from "../components/ui";
import { navigationPour, estActif } from "./navigation";

/**
 * La barre du haut, noire, qui porte toute la navigation — comme celle du
 * site d'Orange Digital Center.
 *
 * Elle remplace la barre latérale et l'ancien en-tête : deux bandeaux qui se
 * partageaient le logo, la recherche, la cloche, le thème et la déconnexion,
 * et qui prenaient à eux deux une colonne de 256 pixels et une ligne de 64.
 *
 * Bureau : entrées directes, menus déroulants par section, puis recherche,
 * notifications et menu du compte. Téléphone : le logo, la recherche et un
 * bouton qui déplie tout le menu sous la barre.
 */

const LIBELLE_ROLE = {
  admin: "Administrateur",
  partner: "Partenaire",
  coach: "Coach / Formateur",
  viewer: "Lecteur",
};

/* Un menu qui se ferme au clic ailleurs et à la touche Échap. */
function useMenu() {
  const [ouvert, setOuvert] = useState(null);
  const ref = useRef(null);
  useEffect(() => {
    if (!ouvert) return;
    const dehors = (e) => {
      if (!ref.current?.contains(e.target)) setOuvert(null);
    };
    const echap = (e) => {
      if (e.key === "Escape") setOuvert(null);
    };
    document.addEventListener("mousedown", dehors);
    document.addEventListener("keydown", echap);
    return () => {
      document.removeEventListener("mousedown", dehors);
      document.removeEventListener("keydown", echap);
    };
  }, [ouvert]);
  return { ouvert, setOuvert, ref };
}

function LienMenu({ item, onClick, pathname }) {
  const Icone = item.icon;
  const actif = estActif(item, pathname);
  return (
    <Link
      to={item.path}
      onClick={onClick}
      role="menuitem"
      aria-current={actif ? "page" : undefined}
      className={clsx("topnav-menu-link", actif && "topnav-menu-link-actif")}
    >
      {Icone && <Icone className="h-4 w-4 shrink-0" aria-hidden="true" />}
      {item.name}
    </Link>
  );
}

function Sections({ sections, onClick, pathname }) {
  return sections.map((s, i) => (
    <div key={s.titre || i} className={clsx(i > 0 && "topnav-menu-separation")}>
      {s.titre && <p className="topnav-menu-titre">{s.titre}</p>}
      {s.items.map((item) => (
        <LienMenu key={item.path} item={item} onClick={onClick} pathname={pathname} />
      ))}
    </div>
  ));
}

export default function TopNav({ onOpenSearch }) {
  const { role, isTeamOdc, isSuperAdmin, hasGoto27, user, logout } = useAuth();
  const { preference, setPreference } = useTheme();
  const location = useLocation();
  const navigate = useNavigate();
  const barre = useRef(null);
  const menus = useMenu();
  const compte = useMenu();
  const [mobileOuvert, setMobileOuvert] = useState(false);

  const safeRole = role || "viewer";
  const entrees = useMemo(
    () => navigationPour({ role: safeRole, isTeamOdc, isSuperAdmin, hasGoto27 }),
    [safeRole, isTeamOdc, isSuperAdmin, hasGoto27]
  );

  /* Les raccourcis de l'ancien bouton « Actions », rangés dans le menu du
     compte. */
  const raccourcis = useMemo(() => {
    const liste = [];
    if (isTeamOdc) {
      liste.push({ name: "Mes tâches", icon: FileText, path: "/mbootay?section=taches" });
      liste.push({ name: "Suivi de la semaine", icon: Calendar, path: "/mbootay?section=suivi" });
    }
    if (safeRole === "admin") {
      liste.push({ name: "Nouveau formulaire", icon: FileText, path: "/formulaires?action=new" });
      liste.push({ name: "Utilisateurs", icon: UserCog, path: "/utilisateurs" });
    }
    return liste;
  }, [isTeamOdc, safeRole]);

  /* Changer de page ferme tout. */
  useEffect(() => {
    menus.setOuvert(null);
    compte.setOuvert(null);
    setMobileOuvert(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname, location.search]);

  /* La hauteur réelle de la barre est publiée en variable CSS : les barres
     collantes des pages s'y accrochent. */
  useEffect(() => {
    const el = barre.current;
    if (!el) return;
    const publier = () =>
      document.documentElement.style.setProperty("--app-header-h", `${el.offsetHeight}px`);
    publier();
    const observateur = new ResizeObserver(publier);
    observateur.observe(el);
    window.addEventListener("resize", publier);
    return () => {
      observateur.disconnect();
      window.removeEventListener("resize", publier);
    };
  }, []);

  const raccourciClavier =
    typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || "") ? "⌘K" : "Ctrl K";

  const deconnecter = async () => {
    await logout();
    /* Après déconnexion, retour à l'écran de connexion : il n'y a plus de
       page d'accueil publique. */
    navigate("/login", { replace: true });
  };

  const nom = user?.full_name || user?.email || LIBELLE_ROLE[safeRole];
  const sombre = preference === "dark";

  return (
    <header ref={barre} className="app-topbar sticky top-0 z-40">
      <div className="topnav-inner">
        {/* Marque */}
        <Link to="/dashboard" className="topnav-marque" aria-label="Inside ODC — tableau de bord">
          <img
            src="/logo-odc-sonatel.png"
            alt="Orange Digital Center Sonatel"
            className="h-8 w-[118px] object-cover object-center"
          />
          <span className="topnav-marque-nom">Inside ODC</span>
        </Link>

        {/* Navigation — bureau */}
        <nav className="topnav-nav" aria-label="Navigation principale" ref={menus.ref}>
          {entrees.map((e) => {
            if (!e.sections) {
              const Icone = e.icon;
              const actif = estActif(e, location.pathname);
              return (
                <Link
                  key={e.path}
                  to={e.path}
                  data-tour={e.tourId}
                  aria-current={actif ? "page" : undefined}
                  className={clsx("topnav-link", actif && "topnav-link-actif")}
                >
                  {Icone && <Icone className="topnav-icone h-4 w-4" aria-hidden="true" />}
                  {e.name}
                </Link>
              );
            }
            const actif = e.sections.some((s) => s.items.some((i) => estActif(i, location.pathname)));
            const ouvert = menus.ouvert === e.titre;
            return (
              <div key={e.titre} className="relative h-full">
                <button
                  type="button"
                  aria-haspopup="menu"
                  aria-expanded={ouvert}
                  onClick={() => menus.setOuvert(ouvert ? null : e.titre)}
                  className={clsx("topnav-link", (actif || ouvert) && "topnav-link-actif")}
                >
                  {e.titre}
                  <ChevronDown className={clsx("h-4 w-4 transition-transform", ouvert && "rotate-180")} aria-hidden="true" />
                </button>
                {ouvert && (
                  <div role="menu" className="topnav-menu anim-dropdown">
                    <Sections sections={e.sections} onClick={() => menus.setOuvert(null)} pathname={location.pathname} />
                  </div>
                )}
              </div>
            );
          })}
        </nav>

        <div className="topnav-outils">
          <button type="button" onClick={onOpenSearch} className="topnav-recherche" aria-label="Rechercher">
            <Search className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="hidden 2xl:inline">Rechercher</span>
            <kbd className="hidden 2xl:inline">{raccourciClavier}</kbd>
          </button>

          <div className="topnav-cloche">
            <NotificationBell />
          </div>

          {/* Compte — bureau */}
          <div className="relative hidden xl:block" ref={compte.ref}>
            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={compte.ouvert === "compte"}
              onClick={() => compte.setOuvert(compte.ouvert ? null : "compte")}
              className="topnav-compte"
              title={nom}
            >
              <Avatar
                userId={user?.id}
                name={user?.full_name}
                email={user?.email}
                updatedAt={user?.avatar_updated_at}
                className="h-9 w-9 rounded-full"
              />
              <ChevronDown className="h-4 w-4" aria-hidden="true" />
            </button>
            {compte.ouvert === "compte" && (
              <div role="menu" className="topnav-menu topnav-menu-droite anim-dropdown">
                <div className="topnav-compte-entete">
                  <p className="truncate font-bold text-white">{nom}</p>
                  <p className="truncate text-xs text-neutral-400">{user?.job_title || LIBELLE_ROLE[safeRole]}</p>
                </div>
                <LienMenu item={{ name: "Mon profil", icon: UserRound, path: "/profil" }} onClick={() => compte.setOuvert(null)} pathname={location.pathname} />
                {raccourcis.length > 0 && (
                  <div className="topnav-menu-separation">
                    <p className="topnav-menu-titre">Raccourcis</p>
                    {raccourcis.map((r) => (
                      <LienMenu key={r.path} item={r} onClick={() => compte.setOuvert(null)} pathname={location.pathname} />
                    ))}
                  </div>
                )}
                <div className="topnav-menu-separation">
                  <p className="topnav-menu-titre">Thème</p>
                  <div className="flex gap-1 px-3 pb-1" role="group" aria-label="Thème de l'interface">
                    {[["light", "Clair", Sun], ["dark", "Sombre", Moon]].map(([cle, libelle, Icone]) => (
                      <button
                        key={cle}
                        type="button"
                        aria-pressed={(cle === "dark") === sombre}
                        onClick={() => setPreference(cle)}
                        className={clsx("topnav-theme", (cle === "dark") === sombre && "topnav-theme-actif")}
                      >
                        <Icone className="h-4 w-4" aria-hidden="true" /> {libelle}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="topnav-menu-separation">
                  <button type="button" role="menuitem" onClick={deconnecter} className="topnav-menu-link w-full">
                    <LogOut className="h-4 w-4" aria-hidden="true" /> Déconnexion
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Menu — téléphone et tablette */}
          <button
            type="button"
            className="topnav-burger"
            onClick={() => setMobileOuvert((v) => !v)}
            aria-expanded={mobileOuvert}
            aria-label={mobileOuvert ? "Fermer le menu" : "Ouvrir le menu"}
          >
            {mobileOuvert ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
          </button>
        </div>
      </div>

      {mobileOuvert && (
        <div className="topnav-mobile">
          <div className="topnav-mobile-compte">
            <Avatar userId={user?.id} name={user?.full_name} email={user?.email} updatedAt={user?.avatar_updated_at} className="h-10 w-10 rounded-full" />
            <div className="min-w-0">
              <p className="truncate font-bold text-white">{nom}</p>
              <p className="truncate text-xs text-neutral-400">{user?.job_title || LIBELLE_ROLE[safeRole]}</p>
            </div>
          </div>
          {entrees.map((e) =>
            e.sections ? (
              <div key={e.titre} className="topnav-menu-separation">
                <p className="topnav-menu-groupe">{e.titre}</p>
                <Sections sections={e.sections} onClick={() => setMobileOuvert(false)} pathname={location.pathname} />
              </div>
            ) : (
              <LienMenu key={e.path} item={e} onClick={() => setMobileOuvert(false)} pathname={location.pathname} />
            )
          )}
          <div className="topnav-menu-separation">
            <LienMenu item={{ name: "Mon profil", icon: Users, path: "/profil" }} onClick={() => setMobileOuvert(false)} pathname={location.pathname} />
            {raccourcis.map((r) => (
              <LienMenu key={r.path} item={r} onClick={() => setMobileOuvert(false)} pathname={location.pathname} />
            ))}
            <div className="flex gap-1 px-3 py-2" role="group" aria-label="Thème de l'interface">
              {[["light", "Clair", Sun], ["dark", "Sombre", Moon]].map(([cle, libelle, Icone]) => (
                <button
                  key={cle}
                  type="button"
                  aria-pressed={(cle === "dark") === sombre}
                  onClick={() => setPreference(cle)}
                  className={clsx("topnav-theme", (cle === "dark") === sombre && "topnav-theme-actif")}
                >
                  <Icone className="h-4 w-4" aria-hidden="true" /> {libelle}
                </button>
              ))}
            </div>
            <button type="button" onClick={deconnecter} className="topnav-menu-link w-full">
              <LogOut className="h-4 w-4" aria-hidden="true" /> Déconnexion
            </button>
          </div>
        </div>
      )}
    </header>
  );
}
