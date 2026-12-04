import Link from "next/link";

/**
 * Un bloc de l'espace membre découpé en SOUS-ONGLETS, au lieu de blocs empilés :
 * une seule partie à l'écran, choisie par l'adresse (`?vue=…`).
 *
 * Des liens et non un `tablist` ARIA : chaque sous-onglet est une adresse, que l'on
 * peut garder ou partager, et qui marche sans JavaScript. `aria-current` dit où
 * l'on est. `scroll={false}` : changer d'onglet ne fait pas remonter la page.
 */

export interface SousOnglet {
  href: string;
  libelle: string;
  actif: boolean;
  /** Un nombre affiché à côté du libellé (propositions en attente…). */
  compte?: number;
}

export function PanneauOnglets({
  libelle,
  onglets,
  children,
}: {
  /** Nom de la navigation pour les lecteurs d'écran. */
  libelle: string;
  onglets: SousOnglet[];
  children: React.ReactNode;
}) {
  const actif = onglets.find((o) => o.actif);
  return (
    <section
      aria-label={actif ? `${libelle} — ${actif.libelle}` : libelle}
      className="rounded-2xl border border-gold/30 bg-surface/75 p-4 backdrop-blur-sm sm:p-6"
    >
      <nav aria-label={libelle} className="-mx-1 overflow-x-auto px-1 pb-1">
        <ul className="inline-flex min-w-max gap-1 rounded-full border border-gold/25 bg-night-deep/50 p-1">
          {onglets.map((o) => (
            <li key={o.href}>
              <Link
                href={o.href}
                scroll={false}
                aria-current={o.actif ? "page" : undefined}
                className={`flex items-center gap-2 whitespace-nowrap rounded-full px-4 py-2 text-sm transition ${
                  o.actif ? "bg-gold/20 text-gold-light" : "text-mist hover:bg-haze/40 hover:text-ink"
                }`}
              >
                {o.libelle}
                {o.compte !== undefined && o.compte > 0 && (
                  <span className="rounded-full bg-gold/25 px-2 py-0.5 text-xs tabular-nums text-gold-light">{o.compte}</span>
                )}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <div className="mt-6">{children}</div>
    </section>
  );
}
