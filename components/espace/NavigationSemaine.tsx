import Link from "next/link";
import { addDays, mondayOf } from "@/lib/dates";
import { semaineDemandee } from "@/lib/presences/core";
import { adressePresences } from "@/lib/membre/regles";

/**
 * Semaine précédente / cette semaine / suivante, pour « Mes présences ».
 *
 * De simples liens : chaque semaine a son adresse, et tout marche sans JavaScript.
 * `scroll={false}` : changer de semaine ne fait pas remonter la page.
 *
 * Un voisin hors des bornes de `semaineDemandee` n'est pas proposé : son adresse
 * ramènerait à la semaine courante, et le bouton « Suivante » mènerait en arrière.
 */
export function NavigationSemaine({ lundi, aujourdHui }: { lundi: string; aujourdHui: string }) {
  const courant = mondayOf(aujourdHui);
  const voisin = (n: number) => {
    const l = addDays(lundi, 7 * n);
    return semaineDemandee(l, aujourdHui) === l ? adressePresences(l, aujourdHui) : null;
  };
  const precedente = voisin(-1);
  const suivante = voisin(1);
  const bouton = "rounded-full border border-gold/30 px-3 py-1.5 text-mist transition hover:border-gold hover:text-ink";
  const inactif = "rounded-full border border-gold/10 px-3 py-1.5 text-mist/40";

  return (
    <nav aria-label="Changer de semaine" className="flex flex-wrap items-center gap-2 text-sm">
      {precedente ? (
        <Link href={precedente} scroll={false} rel="prev" aria-label="Semaine précédente" className={bouton}>
          ‹ Précédente
        </Link>
      ) : (
        <span aria-hidden className={inactif}>
          ‹ Précédente
        </span>
      )}
      <Link
        href={adressePresences(courant, aujourdHui)}
        scroll={false}
        aria-current={lundi === courant ? "page" : undefined}
        className={lundi === courant ? "rounded-full bg-gold/20 px-3 py-1.5 text-gold-light" : bouton}
      >
        Cette semaine
      </Link>
      {suivante ? (
        <Link href={suivante} scroll={false} rel="next" aria-label="Semaine suivante" className={bouton}>
          Suivante ›
        </Link>
      ) : (
        <span aria-hidden className={inactif}>
          Suivante ›
        </span>
      )}
    </nav>
  );
}
