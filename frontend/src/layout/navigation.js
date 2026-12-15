import {
  LayoutDashboard,
  Calendar,
  Users,
  Building2,
  Layers,
  UserCog,
  MessageSquare,
  FileText,
  Award,
  ShieldCheck,
  ShieldAlert,
  KanbanSquare,
  Rocket,
  Sparkles,
  Wallet,
  Activity,
  Camera,
} from "lucide-react";

/**
 * La navigation, à l'horizontale, à la manière du site d'Orange Digital
 * Center : trois entrées directes — le travail de tous les jours — puis des
 * menus déroulants, chacun découpé en sections.
 *
 * La barre latérale empilait seize entrées en six groupes : elle débordait de
 * l'écran d'un administrateur, et prenait 256 pixels de large à chaque page.
 *
 * Un menu dont une seule entrée est visible pour le rôle connecté devient un
 * lien direct (un partenaire qui a GOTO27 voit « GOTO27 », pas « Équipe ODC »
 * ouvrant une liste d'une ligne). Un menu vide n'apparaît pas.
 */
export const NAVIGATION = [
  {
    name: "Tableau de bord",
    icon: LayoutDashboard,
    path: "/dashboard",
    roles: ["admin", "partner", "coach", "viewer"],
    tourId: "nav-dashboard",
  },
  {
    name: "Activités",
    icon: Calendar,
    path: "/activities",
    roles: ["admin", "partner", "coach", "viewer"],
    tourId: "nav-activities",
    matchPrefix: true,
  },
  {
    name: "Participants",
    icon: Users,
    path: "/participants",
    roles: ["admin", "partner", "coach", "viewer"],
    tourId: "nav-participants",
    matchPrefix: true,
  },
  {
    titre: "Équipe ODC",
    sections: [
      {
        items: [
          { name: "Mbootay", icon: KanbanSquare, path: "/mbootay", matchPrefix: true, teamOnly: true },
          { name: "Xallette Space", icon: Rocket, path: "/cm-xalette", matchPrefix: true, teamOnly: true },
          { name: "GOTO27", icon: Sparkles, path: "/goto27", matchPrefix: true, roles: ["admin", "partner", "coach"], goto27Only: true },
        ],
      },
    ],
  },
  {
    titre: "Gestion",
    sections: [
      {
        /* Ce qui s'adresse aux participants et aux partenaires. */
        titre: "Animation",
        items: [
          { name: "Formulaires", icon: FileText, path: "/formulaires", matchPrefix: true, roles: ["admin"] },
          /* Admins et équipe ODC : on affiche le QR code aux événements. */
          { name: "Droit à l'image", icon: Camera, path: "/droits-image", matchPrefix: true, teamOnly: true },
          { name: "Campagnes", icon: MessageSquare, path: "/campagnes", matchPrefix: true, roles: ["admin"] },
          { name: "Vote / Jury", icon: Award, path: "/vote", matchPrefix: true, roles: ["admin"] },
        ],
      },
      {
        /* Les données de référence, qu'on consulte rarement mais qui
           structurent tout le reste. */
        titre: "Référentiel",
        items: [
          { name: "Partenaires", icon: Building2, path: "/partenaires", matchPrefix: true, roles: ["admin"] },
          { name: "Dispositifs", icon: Layers, path: "/dispositifs", matchPrefix: true, roles: ["admin"] },
          { name: "Attestations", icon: Award, path: "/modeles-attestation", matchPrefix: true, roles: ["admin"] },
        ],
      },
    ],
  },
  {
    titre: "Administration",
    sections: [
      {
        /* Qui a accès, ce qui est fiable, ce qui s'est passé. */
        titre: "Gouvernance",
        items: [
          { name: "Utilisateurs", icon: UserCog, path: "/utilisateurs", matchPrefix: true, roles: ["admin"] },
          { name: "Fiabilité", icon: ShieldAlert, path: "/fiabilite", matchPrefix: true, roles: ["admin"] },
          { name: "Journaux d'audit", icon: ShieldCheck, path: "/audit", matchPrefix: true, roles: ["admin"] },
        ],
      },
      {
        /* Ce que coûtent les séances : pour un Admin + seulement. Le menu ne
           protège rien — c'est le serveur qui refuse — mais montrer une porte
           fermée n'a pas d'intérêt. */
        titre: "Direction",
        adminPlus: true,
        items: [
          { name: "Budget", icon: Wallet, path: "/budget", matchPrefix: true },
          { name: "Audience", icon: Activity, path: "/audience", matchPrefix: true },
        ],
      },
    ],
  },
];

/* Ce qu'un compte voit d'une entrée. */
function itemVisible(item, acces) {
  return (
    (!item.roles || item.roles.includes(acces.role)) &&
    (!item.teamOnly || acces.isTeamOdc) &&
    /* GOTO27 : un partenaire dont l'accès est fermé ne voit plus l'entrée,
       plutôt que de tomber sur un refus. */
    (!item.goto27Only || acces.hasGoto27)
  );
}

/**
 * La navigation telle que ce compte la voit : entrées directes et menus,
 * sections vides retirées, menu à une seule entrée changé en lien direct.
 * @param {{ role: string, isTeamOdc: boolean, isSuperAdmin: boolean, hasGoto27: boolean }} acces
 */
export function navigationPour(acces) {
  const resultat = [];
  for (const entree of NAVIGATION) {
    if (!entree.sections) {
      if (itemVisible(entree, acces)) resultat.push(entree);
      continue;
    }
    const sections = entree.sections
      .filter((s) => !s.adminPlus || acces.isSuperAdmin)
      .map((s) => ({ ...s, items: s.items.filter((i) => itemVisible(i, acces)) }))
      .filter((s) => s.items.length);
    const items = sections.flatMap((s) => s.items);
    if (!items.length) continue;
    if (items.length === 1) resultat.push(items[0]);
    else resultat.push({ ...entree, sections });
  }
  return resultat;
}

/* L'entrée est-elle celle de la page ouverte ? */
export function estActif(item, pathname) {
  if (item.matchPrefix) return pathname === item.path || pathname.startsWith(`${item.path}/`) || pathname.startsWith(`${item.path}?`);
  return pathname === item.path;
}
