import PageHeader from "../ui/PageHeader";

/**
 * En-tête des pages de gestion. Il suit désormais le modèle commun
 * (components/ui/PageHeader.jsx, charte Orange) au lieu de son propre bloc
 * dégradé : les mêmes titres partout. L'interface d'appel ne change pas.
 */
// eslint-disable-next-line no-unused-vars
export default function AdminPageHeader({ title, subtitle, buttonLabel, buttonIcon: ButtonIcon, onAdd, icon }) {
  return (
    <PageHeader
      eyebrow="Espace de gestion"
      title={title}
      subtitle={subtitle}
      actions={
        onAdd && buttonLabel ? (
          <button type="button" onClick={onAdd} className="btn-primary shrink-0">
            {ButtonIcon ? <ButtonIcon className="h-4 w-4" aria-hidden="true" /> : null}
            {buttonLabel}
          </button>
        ) : null
      }
    />
  );
}
