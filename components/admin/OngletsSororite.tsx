import Link from "next/link";

/**
 * Les onglets de « Équipe & membres » dans l'admin : les fiches (la liste du registre,
 * `/admin/staff`), l'espace membre (`/admin/espace-membres`), descriptions à
 * valider et infos privées, et la liaison des fiches à leurs comptes Discord
 * (`/admin/espace-membres/comptes`). Un seul endroit pour tout ce qui touche aux
 * membres, au lieu d'une entrée de menu de plus.
 *
 * Les pages qui les montrent sont TOUTES gardées par le même module, `staff` : un
 * onglet visible ne doit jamais éjecter vers /admin.
 */

export type OngletSororite = "fiches" | "descriptions" | "infos" | "comptes";

export function OngletsSororite({ actif, enAttente }: { actif: OngletSororite; enAttente: number }) {
  const onglets: { cle: OngletSororite; libelle: string; href: string; compte?: number }[] = [
    { cle: "fiches", libelle: "Fiches", href: "/admin/staff" },
    { cle: "descriptions", libelle: "Descriptions à valider", href: "/admin/espace-membres", compte: enAttente },
    { cle: "infos", libelle: "Infos privées", href: "/admin/espace-membres?vue=infos" },
    { cle: "comptes", libelle: "Comptes Discord", href: "/admin/espace-membres/comptes" },
  ];
  return (
    <nav aria-label="Équipe & membres" className="mt-6 flex flex-wrap gap-2 border-b border-gold/25 pb-4">
      {onglets.map((o) => (
        <Link
          key={o.cle}
          href={o.href}
          scroll={false}
          aria-current={o.cle === actif ? "page" : undefined}
          className={`inline-flex items-center gap-2 rounded-full border px-4 py-1.5 text-xs transition ${
            o.cle === actif
              ? "border-gold-bright bg-gold/15 text-gold-light"
              : "border-gold/30 text-mist hover:border-gold hover:text-ink"
          }`}
        >
          {o.libelle}
          {o.compte !== undefined && o.compte > 0 && (
            <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-gold px-1.5 py-0.5 text-xs font-medium leading-none text-ink">
              {o.compte}
            </span>
          )}
        </Link>
      ))}
    </nav>
  );
}
