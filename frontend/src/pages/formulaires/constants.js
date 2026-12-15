import {
  Type, AlignLeft, Mail, Phone, Link2, Hash, SlidersHorizontal, CalendarDays,
  Clock, ListChecks, CircleDot, SquareCheck, ToggleLeft, Star, Heading2,
} from "lucide-react";

/* Les types de question, rangés comme dans le sélecteur. La section
   (« separator ») n'y figure pas : elle se crée par son propre bouton, et
   elle n'est pas une question. */
export const FIELD_TYPES = [
  { value: "text",      label: "Texte court",      Icon: Type,              group: "Texte"      },
  { value: "textarea",  label: "Texte long",       Icon: AlignLeft,         group: "Texte"      },
  { value: "email",     label: "E-mail",           Icon: Mail,              group: "Contact"    },
  { value: "phone",     label: "Téléphone",        Icon: Phone,             group: "Contact"    },
  { value: "url",       label: "Lien",             Icon: Link2,             group: "Contact"    },
  { value: "number",    label: "Nombre",           Icon: Hash,              group: "Nombre"     },
  { value: "scale",     label: "Échelle",          Icon: SlidersHorizontal, group: "Nombre"     },
  { value: "date",      label: "Date",             Icon: CalendarDays,      group: "Date"       },
  { value: "time",      label: "Heure",            Icon: Clock,             group: "Date"       },
  { value: "select",    label: "Liste déroulante", Icon: ListChecks,        group: "Choix"      },
  { value: "radio",     label: "Choix unique",     Icon: CircleDot,         group: "Choix"      },
  { value: "checkbox",  label: "Cases à cocher",   Icon: SquareCheck,       group: "Choix"      },
  { value: "yes_no",    label: "Oui / Non",        Icon: ToggleLeft,        group: "Choix"      },
  { value: "rating",    label: "Étoiles (1 à 5)",  Icon: Star,              group: "Évaluation" },
];

export const SECTION_TYPE = { value: "separator", label: "Section", Icon: Heading2 };

export function typeDeChamp(value) {
  return value === "separator" ? SECTION_TYPE : FIELD_TYPES.find((t) => t.value === value) || FIELD_TYPES[0];
}

/* Les types dont la réponse est un choix parmi des options : ce sont eux qui
   peuvent faire sauter à une page ou à la fin. */
export const TYPES_A_OPTIONS = ["select", "radio", "checkbox", "yes_no"];
export const TYPES_A_SAUT = ["select", "radio", "yes_no"];

export const CONDITION_OPERATORS = [
  { value: "eq",           label: "est",              choix: true  },
  { value: "neq",          label: "n'est pas",        choix: true  },
  { value: "contains",     label: "contient",         choix: true  },
  { value: "starts_with",  label: "commence par",     choix: false },
  { value: "ends_with",    label: "finit par",        choix: false },
  { value: "gt",           label: "est supérieur à",  choix: false },
  { value: "gte",          label: "est au moins",     choix: false },
  { value: "lt",           label: "est inférieur à",  choix: false },
  { value: "lte",          label: "est au plus",      choix: false },
  { value: "is_empty",     label: "est sans réponse", choix: true  },
  { value: "is_not_empty", label: "a une réponse",    choix: true  },
];

export const OPERATEURS_SANS_VALEUR = ["is_empty", "is_not_empty"];

export const FORM_EDITOR_DRAFT_KEY = "inside_odc_form_editor_draft_v1";
