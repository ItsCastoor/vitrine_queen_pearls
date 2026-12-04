import Link from "next/link";
import { libelleJour } from "@/lib/dates";
import { formeDuJour, resumeDuMois, type CaseCalendrier, type Mois } from "@/lib/membre/graphiques";
import { heureCourte } from "@/lib/schedule/layout";

/**
 * Le mois en calendrier : chaque jour où la personne était (ou sera) présente porte
 * son nombre d'activités.
 *
 * Passé et à venir se distinguent par la FORME autant que par la couleur (`formeDuJour`) :
 * case pleine avec ✓ (« tu étais là »), case en pointillé sans coche (« tu as dit
 * venir »). Un jour MIXTE — aujourd'hui, une activité faite et une à venir — est
 * plein, avec ✓ et le nombre à venir à part (« ✓ 1 +1 ») : en pointillé, il taisait
 * la séance de 14 h où elle était. Le cercle marque aujourd'hui. Sans JavaScript ; un
 * texte masqué donne à chaque case son contenu en toutes lettres.
 */

const JOURS = ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"];
const presenceS = (n: number) => `${n} présence${n > 1 ? "s" : ""}`;

/** « 2 présences (Dressage 14h, Saut 21h) : 1 faite, 1 à venir » */
function detail(c: CaseCalendrier): string {
  const { faites, aVenir } = formeDuJour(c);
  const quoi = c.activites.map((o) => `${o.title.trim() || "Activité"} ${heureCourte(o.startTime)}`);
  if (c.retirees > 0) {
    quoi.push(c.retirees === 1 ? "une activité retirée du programme depuis" : `${c.retirees} activités retirées du programme depuis`);
  }
  const quand = aVenir === 0 ? "" : faites === 0 ? ", à venir" : ` : ${faites} faite${faites > 1 ? "s" : ""}, ${aVenir} à venir`;
  return `${presenceS(faites + aVenir)} (${quoi.join(", ")})${quand}`;
}

export function CalendrierPresences({
  mois,
  semaines,
  liens,
}: {
  mois: Mois;
  semaines: CaseCalendrier[][];
  /** Adresses des mois voisins (`null` hors des bornes) et du mois courant (`null` si on y est). */
  liens: { precedent: string | null; courant: string | null; suivant: string | null };
}) {
  const duMois = semaines.flat().filter((c) => c.dansLeMois);
  const total = duMois.reduce((s, c) => s + c.activites.length + c.retirees, 0);
  const aVenir = duMois.reduce((s, c) => s + c.aVenir, 0);
  const bouton = "rounded-full border border-gold/30 px-3 py-1.5 text-mist transition hover:border-gold hover:text-ink";
  const resume = resumeDuMois(total, aVenir, mois.libelle);

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="font-serif text-2xl capitalize text-gold-light">{mois.libelle}</p>
        <nav aria-label="Changer de mois" className="flex items-center gap-2 text-sm">
          {liens.precedent && (
            <Link href={liens.precedent} scroll={false} rel="prev" aria-label="Mois précédent" className={bouton}>
              ‹ Précédent
            </Link>
          )}
          {liens.courant && (
            <Link href={liens.courant} scroll={false} className={bouton}>
              Ce mois-ci
            </Link>
          )}
          {liens.suivant && (
            <Link href={liens.suivant} scroll={false} rel="next" aria-label="Mois suivant" className={bouton}>
              Suivant ›
            </Link>
          )}
        </nav>
      </div>

      <table className="mt-4 w-full table-fixed border-separate border-spacing-1 text-center">
        <caption className="sr-only">{`Mes présences en ${mois.libelle} : ${resume}`}</caption>
        <thead>
          <tr>
            {JOURS.map((j) => (
              <th key={j} scope="col" className="pb-1 text-xs font-normal uppercase tracking-wider text-mist">
                {j}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {semaines.map((s) => (
            <tr key={s[0].date}>
              {s.map((c) => {
                const { forme, faites, aVenir: aVenirDuJour } = formeDuJour(c);
                const style = !c.dansLeMois
                  ? "text-mist/30"
                  : forme === "vide"
                    ? "bg-night-deep/40 text-ink"
                    : forme === "a-venir"
                      ? "border border-dashed border-gold-light bg-gold/10 text-ink"
                      : "bg-gold font-semibold text-ink";
                // Deux morceaux insécables : sur téléphone, « +1 » passe à la ligne entier.
                const chiffre =
                  forme === "a-venir" ? (
                    aVenirDuJour
                  ) : (
                    <>
                      <span className="whitespace-nowrap">{`✓ ${faites}`}</span>
                      {forme === "mixte" && (
                        <>
                          {" "}
                          <span className="whitespace-nowrap">{`+${aVenirDuJour}`}</span>
                        </>
                      )}
                    </>
                  );
                return (
                  <td
                    key={c.date}
                    title={c.dansLeMois ? `${libelleJour(c.date)}${forme !== "vide" ? ` — ${detail(c)}` : ""}` : undefined}
                    className={`h-11 rounded-lg align-top text-sm sm:h-14 ${style} ${
                      c.estAujourdHui ? "ring-2 ring-gold-bright ring-offset-2 ring-offset-surface" : ""
                    }`}
                  >
                    {/* Les jours du mois voisin complètent la ligne, sans rien porter. */}
                    <span aria-hidden={!c.dansLeMois || undefined} className="block pt-1">
                      {Number(c.date.slice(8))}
                    </span>
                    {c.dansLeMois && forme !== "vide" && (
                      <>
                        <span aria-hidden className="block text-xs tabular-nums sm:text-sm">
                          {chiffre}
                        </span>
                        <span className="sr-only">{` : ${detail(c)}`}</span>
                      </>
                    )}
                    {c.estAujourdHui && <span className="sr-only">{" (aujourd'hui)"}</span>}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>

      <p className="mt-4 text-sm text-mist">{resume}</p>
      <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-xs text-mist">
        <li className="flex items-center gap-2">
          <span aria-hidden className="inline-block h-3 w-3 rounded-sm bg-gold" />
          Tu étais là (✓ et le nombre d&apos;activités)
        </li>
        <li className="flex items-center gap-2">
          <span aria-hidden className="inline-block h-3 w-3 rounded-sm border border-dashed border-gold-light bg-gold/10" />
          Tu as dit venir (à venir)
        </li>
        <li className="flex items-center gap-2">
          <span aria-hidden className="inline-block h-3 w-3 rounded-sm bg-gold" />
          {"« ✓ 1 +1 » : une activité faite aujourd'hui, une autre encore à venir"}
        </li>
        <li className="flex items-center gap-2">
          <span aria-hidden className="inline-block h-3 w-3 rounded-full ring-2 ring-gold-bright" />
          Aujourd&apos;hui
        </li>
      </ul>
    </>
  );
}
