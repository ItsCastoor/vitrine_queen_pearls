import Link from "next/link";
import { category, DAY_LABELS, DAY_SHORT } from "@/lib/schedule/categories";
import type { DaySchedule, Occurrence } from "@/lib/schedule/core";
import { geometrie, lignesDe, plage, repartirEnCouloirs } from "@/lib/schedule/layout";

/**
 * Grille hebdomadaire de l'admin.
 *
 * Même géométrie que la grille publique (`lib/schedule/layout.ts`), mais les
 * cartes sont des liens : cliquer une séance la sélectionne, et le formulaire
 * d'édition s'ouvre sous la grille. Une colonne fait environ 120 px dans le
 * panneau admin — de quoi lire un titre et un horaire, pas de quoi loger un
 * formulaire de six champs. La grille situe, le panneau édite.
 *
 * Tout l'état tient dans l'URL (`?semaine=…&seance=…`), donc aucun composant
 * client : la sélection survit au rechargement, se partage, et revient telle
 * quelle après une Server Action.
 */

interface Props {
  jours: DaySchedule[];
  /** Lundi de la semaine affichée, en YYYY-MM-DD. */
  semaine: string;
  /** `key` de l'occurrence sélectionnée, s'il y en a une. */
  selection?: string;
  /**
   * Présences annoncées par séance (clé d'occurrence), pour qui a le droit de les
   * voir. Absent : pas le droit, ou lecture impossible — aucun compteur, plutôt
   * qu'un « 0 » qui mentirait.
   */
  presences?: ReadonlyMap<string, number>;
}

const HAUTEUR_LIGNE = "2rem";

/**
 * Lien vers le panneau d'édition.
 *
 * Le fragment `#panneau` n'est pas décoratif : Next déplace le défilement ET le
 * focus sur l'élément visé. Sans lui, cliquer une séance de dimanche ouvrirait
 * un formulaire situé plus bas que l'écran, et rien ne semblerait se passer.
 */
function lien(semaine: string, params: Record<string, string>): string {
  const q = new URLSearchParams({ semaine, ...params });
  return `/admin/emploi-du-temps?${q.toString()}#panneau`;
}

/** Ce qui distingue visuellement une séance touchée cette semaine. */
function etat(o: Occurrence): { anneau: string; puce: string | null } {
  if (o.cancelled) return { anneau: "border-danger/50 bg-night-deep/70", puce: "Annulée" };
  if (o.modified) return { anneau: category(o.category).card, puce: "Modifiée" };
  return { anneau: category(o.category).card, puce: null };
}

function Carte({
  o,
  semaine,
  selectionnee,
  nbPresences = 0,
}: {
  o: Occurrence;
  semaine: string;
  selectionnee: boolean;
  nbPresences?: number;
}) {
  const { anneau, puce } = etat(o);

  // Un événement du site ne s'édite pas ici : il a son propre écran.
  const contenu = (
    <>
      <p className="text-[10px] font-medium uppercase tracking-wider text-gold-light">
        {plage(o)}
      </p>
      <p
        className={`qp-title text-sm leading-tight ${
          o.cancelled ? "text-mist/70 line-through" : "text-ink"
        }`}
      >
        {o.title}
      </p>
      {puce && (
        <p
          className={`mt-0.5 text-[10px] uppercase tracking-wider ${
            o.cancelled ? "text-danger" : "text-gold-bright"
          }`}
        >
          {puce}
        </p>
      )}
      {o.kind === "event" && (
        <p className="mt-0.5 text-[10px] uppercase tracking-wider text-mist">Événement</p>
      )}
      {/* Une séance annulée ne compte plus les présences qui y étaient annoncées. */}
      {nbPresences > 0 && !o.cancelled && (
        <p className="mt-0.5 text-[10px] uppercase tracking-wider text-mist">
          {`${nbPresences} présence${nbPresences > 1 ? "s" : ""}`}
        </p>
      )}
    </>
  );

  const classes = `block h-full overflow-hidden rounded-lg border p-2 text-left transition ${anneau} ${
    selectionnee
      ? "outline outline-2 outline-offset-1 outline-gold-bright"
      : "hover:brightness-125"
  }`;

  return (
    <Link
      href={lien(semaine, { seance: o.key })}
      className={classes}
      aria-current={selectionnee ? "true" : undefined}
    >
      {contenu}
    </Link>
  );
}

/** Le « + » d'en-tête de colonne : ajouter une activité ce jour-là. */
function BoutonAjout({
  date,
  semaine,
  actif,
  compact = false,
}: {
  date: string;
  semaine: string;
  actif: boolean;
  compact?: boolean;
}) {
  return (
    <Link
      href={lien(semaine, { jour: date })}
      aria-label={`Ajouter une activité le ${date}`}
      title="Ajouter une activité ce jour-là"
      className={`inline-flex items-center justify-center rounded-full border text-xs leading-none transition ${
        compact ? "h-6 w-6" : "h-5 w-5"
      } ${
        actif
          ? "border-gold-bright bg-gold-bright/20 text-gold-bright"
          : "border-gold/30 text-mist hover:border-gold hover:text-gold-light"
      }`}
    >
      +
    </Link>
  );
}

export function AdminWeekGrid({ jours, semaine, selection, presences }: Props) {
  const g = geometrie(jours);
  const colonnes = "3rem repeat(7, minmax(0, 1fr))";

  return (
    <>
      {/* ---------- Grille : à partir de md ---------- */}
      <div className="hidden md:block">
        <div className="grid gap-x-1.5" style={{ gridTemplateColumns: colonnes }}>
          <div />
          {jours.map((j, i) => (
            <div key={j.date} className="border-b border-gold/25 pb-2 text-center">
              <p className="text-[11px] uppercase tracking-[0.15em] text-gold-light">
                {DAY_LABELS[i]}
              </p>
              <div className="mt-0.5 flex items-center justify-center gap-1.5">
                <span className="text-[11px] text-mist">
                  {j.date.slice(8)}/{j.date.slice(5, 7)}
                </span>
                <BoutonAjout date={j.date} semaine={semaine} actif={false} />
              </div>
            </div>
          ))}
        </div>

        <div
          className="grid gap-x-1.5"
          style={{
            gridTemplateColumns: colonnes,
            gridTemplateRows: `repeat(${g.lignes}, ${HAUTEUR_LIGNE})`,
          }}
        >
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
                <div
                  className="grid h-full gap-x-1"
                  style={{
                    gridTemplateColumns: `repeat(${nbCouloirs}, minmax(0, 1fr))`,
                    gridTemplateRows: `repeat(${g.lignes}, ${HAUTEUR_LIGNE})`,
                  }}
                >
                  {/* Cliquer un trou horaire ouvre l'ajout à cette heure-là.
                      Masqués au clavier : le « + » de l'en-tête porte déjà ce
                      chemin, et sept jours d'heures pleines ajouteraient des
                      dizaines de tabulations sans rien offrir de plus. */}
                  {g.heures.map((h, i) => (
                    <Link
                      key={`creneau-${h}`}
                      href={lien(semaine, {
                        jour: j.date,
                        heure: `${String(h).padStart(2, "0")}:00`,
                      })}
                      aria-hidden
                      tabIndex={-1}
                      className="flex items-center justify-center rounded-lg border border-dashed border-gold/50 bg-gold/10 text-sm text-gold-light opacity-0 transition hover:opacity-100"
                      style={{ gridColumn: "1 / -1", gridRow: `${i * 2 + 1} / span 2` }}
                    >
                      +
                    </Link>
                  ))}
                  {placees.map(({ o, couloir }) => {
                    const { debut, fin } = lignesDe(o, g);
                    return (
                      <div
                        key={o.key}
                        className="pb-1"
                        style={{ gridColumn: couloir + 1, gridRow: `${debut} / ${fin}` }}
                      >
                        <Carte
                          o={o}
                          semaine={semaine}
                          selectionnee={o.key === selection}
                          nbPresences={presences?.get(o.key) ?? 0}
                        />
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
      <div className="space-y-5 md:hidden">
        {jours.map((j, i) => (
          <section key={j.date}>
            <div className="mb-2 flex items-center justify-between border-b border-gold/25 pb-2">
              <h3 className="qp-overline">
                {DAY_SHORT[i]} {j.date.slice(8)}/{j.date.slice(5, 7)}
              </h3>
              <BoutonAjout date={j.date} semaine={semaine} actif={false} compact />
            </div>
            {j.occurrences.length === 0 ? (
              <p className="text-sm italic text-mist/70">Rien de prévu.</p>
            ) : (
              <div className="space-y-2">
                {j.occurrences.map((o) => (
                  <Carte
                    key={o.key}
                    o={o}
                    semaine={semaine}
                    selectionnee={o.key === selection}
                    nbPresences={presences?.get(o.key) ?? 0}
                  />
                ))}
              </div>
            )}
          </section>
        ))}
      </div>
    </>
  );
}
