/**
 * En-tête de page, à la charte Orange : un surtitre discret, le titre en
 * orange, le sous-titre en gris, un filet en dessous ; les actions à droite.
 *
 * Il remplace des en-têtes composés à la main page par page — un bloc dégradé
 * ici, un bloc noir là, rien ailleurs — qui faisaient de chaque écran un site
 * différent.
 *
 * `icon` est accepté et ignoré : la charte n'en met pas devant le titre, et
 * les pages qui en passent une n'ont pas à changer.
 */
// eslint-disable-next-line no-unused-vars
export default function PageHeader({ eyebrow, title, subtitle, icon, actions, children }) {
  return (
    <header className="page-header">
      <div className="min-w-0">
        {eyebrow && <p className="page-header-eyebrow">{eyebrow}</p>}
        <h1 className="page-header-titre">{title}</h1>
        {subtitle && <p className="page-header-sous-titre">{subtitle}</p>}
        {children}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}
