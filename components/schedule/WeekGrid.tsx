import Link from "next/link";
import { category, DAY_LABELS, DAY_SHORT } from "@/lib/schedule/categories";
import type { DaySchedule, Occurrence } from "@/lib/schedule/core";
import type { Fiche } from "@/lib/schedule/reports";
import { aDuDetail } from "./FicheModale";
import { geometrie, lignesDe, plage, repartirEnCouloirs } from "@/lib/schedule/layout";

/**
 * Grille hebdomadaire du site public.
 *
 * Composant serveur : l'affichage n'a besoin d'aucune interactivité, la
 * navigation entre semaines se fait par de simples liens. Aucun JavaScript
 * n'est envoyé au navigateur pour cette page.
 *
 * Deux rendus cohabitent : une grille sept colonnes au-dessus de `md`, et une
 * liste jour par jour en dessous. Sept colonnes sur un écran de téléphone
 * donneraient des cartes de trois caractères de large.
 *
 * La géométrie (bornes, couloirs, conversion horaire → ligne) vit dans
 * `lib/schedule/layout.ts`, partagée avec la grille de l'admin.
 */

const HAUTEUR_LIGNE = "2.25rem";

function Carte({
  o,
  fiche,
  dense = false,
}: {
  o: Occurrence;
  fiche?: Fiche;
  dense?: boolean;
}) {
  const cat = category(o.category);
  const nbPhotos = fiche?.photos.length ?? 0;
  const ouvrable = aDuDetail(o, fiche);

  const contenu = (
    <>
      <p
        className={`text-[11px] font-medium uppercase tracking-wider ${
          o.cancelled ? "text-mist/70" : "text-gold-light"
        }`}
      >
        {plage(o)}
      </p>
      <p
        className={`qp-title text-base leading-tight ${
          o.cancelled ? "text-mist/70 line-through" : "text-ink"
        }`}
      >
        {o.title}
      </p>
      {ouvrable && (
        <p className="mt-1 text-[11px] uppercase tracking-wider text-gold-bright">
          {nbPhotos > 0 ? (
            <>
              <span aria-hidden>📷</span> {nbPhotos} photo{nbPhotos > 1 ? "s" : ""}
            </>
          ) : (
            "Voir le détail"
          )}
        </p>
      )}
      {o.cancelled ? (
        <p className="mt-1 text-[11px] uppercase tracking-wider text-danger">
          Annulé{o.reason ? ` — ${o.reason}` : ""}
        </p>
      ) : (
        o.description &&
        !dense && (
          <p className="mt-1 line-clamp-3 text-xs leading-snug text-mist">{o.description}</p>
        )
      )}
    </>
  );

  const classes = `block h-full overflow-hidden rounded-lg border p-2.5 text-left transition ${
    o.cancelled ? "border-mist/30 bg-night-deep/60 opacity-70" : cat.card
  }`;

  // Le détail de la séance prime sur le lien d'événement : c'est le contenu le
  // plus proche de ce que le visiteur regarde. L'ancre ouvre la modale sans
  // quitter la page, ni charger quoi que ce soit.
  //
  // Y compris sur une séance annulée : la modale dit alors l'annulation et son
  // motif, ce qui vaut mieux que de rendre la description injoignable.
  if (ouvrable) {
    return (
      <a href={`#fiche-${o.key}`} className={classes}>
        {contenu}
      </a>
    );
  }

  // Un événement du site mène à sa page détaillée ; un créneau n'a rien à ouvrir.
  return o.eventSlug && !o.cancelled ? (
    <Link href={`/evenements/${o.eventSlug}`} className={classes}>
      {contenu}
    </Link>
  ) : (
    <div className={classes}>{contenu}</div>
  );
}

export function WeekGrid({
  jours,
  fiches,
}: {
  jours: DaySchedule[];
  /** Comptes rendus publiés de la semaine, indexés par clé d'occurrence. */
  fiches?: Map<string, Fiche>;
}) {
  const g = geometrie(jours);

  if (!jours.some((j) => j.occurrences.length > 0)) {
    return (
      <p className="qp-card p-10 text-center font-serif text-lg text-mist">
        Aucune activité programmée cette semaine.
      </p>
    );
  }

  const colonnes = "3.5rem repeat(7, minmax(0, 1fr))";

  return (
    <>
      <div className="hidden md:block">
        {/* En-tête séparé du corps : cela évite de décaler toutes les lignes
            horaires d'un cran pour lui faire de la place, source d'erreurs
            d'alignement d'une demi-heure. */}
        <div className="grid gap-x-2" style={{ gridTemplateColumns: colonnes }}>
          <div />
          {jours.map((j, i) => (
            <div key={j.date} className="border-b border-gold/25 pb-2 text-center">
              <p className="text-xs uppercase tracking-[0.2em] text-gold-light">{DAY_LABELS[i]}</p>
              <p className="text-[11px] text-mist">
                {j.date.slice(8)}/{j.date.slice(5, 7)}
              </p>
            </div>
          ))}
        </div>

        <div
          className="grid gap-x-2"
          style={{
            gridTemplateColumns: colonnes,
            gridTemplateRows: `repeat(${g.lignes}, ${HAUTEUR_LIGNE})`,
          }}
        >
          {/* Repères horaires et filets, purement décoratifs. */}
          {g.heures.map((h, i) => (
            <div key={`h-${h}`} aria-hidden style={{ gridColumn: 1, gridRow: `${i * 2 + 1} / span 2` }}>
              <span className="text-[11px] text-mist/70">{h}h</span>
            </div>
          ))}
          {g.heures.map((h, i) => (
            <div
              key={`f-${h}`}
              aria-hidden
              className="border-t border-gold/10"
              style={{ gridColumn: "2 / -1", gridRow: i * 2 + 1 }}
            />
          ))}

          {jours.map((j, iJour) => {
            const { placees, nbCouloirs } = repartirEnCouloirs(j.occurrences);
            return (
              <div key={j.date} style={{ gridColumn: iJour + 2, gridRow: "1 / -1" }} className="grid">
                {/* Grille interne : mêmes lignes horaires, un couloir par
                    activité simultanée. */}
                <div
                  className="grid h-full gap-x-1"
                  style={{
                    gridTemplateColumns: `repeat(${nbCouloirs}, minmax(0, 1fr))`,
                    gridTemplateRows: `repeat(${g.lignes}, ${HAUTEUR_LIGNE})`,
                  }}
                >
                  {placees.map(({ o, couloir }) => {
                    const { debut, fin } = lignesDe(o, g);
                    return (
                      <div
                        key={o.key}
                        className="pb-1"
                        style={{ gridColumn: couloir + 1, gridRow: `${debut} / ${fin}` }}
                      >
                        <Carte o={o} fiche={fiches?.get(o.key)} dense />
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* ---------- Liste : en dessous de md ---------- */}
      <div className="space-y-6 md:hidden">
        {jours.map((j, i) => (
          <section key={j.date}>
            <h3 className="qp-overline mb-3 border-b border-gold/25 pb-2">
              {DAY_SHORT[i]} {j.date.slice(8)}/{j.date.slice(5, 7)}
            </h3>
            {j.occurrences.length === 0 ? (
              <p className="text-sm italic text-mist/70">Rien de prévu.</p>
            ) : (
              <div className="space-y-2">
                {j.occurrences.map((o) => (
                  <Carte key={o.key} o={o} fiche={fiches?.get(o.key)} />
                ))}
              </div>
            )}
          </section>
        ))}
      </div>
    </>
  );
}
