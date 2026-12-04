import Link from "next/link";
import { JOURS_SEMAINE, addDays, isoDayOfWeek, libelleCourt, libelleJour, libelleSemaine } from "@/lib/dates";
import { PRESENCES_REQUISES } from "@/lib/presences/core";
import type { Occurrence } from "@/lib/schedule/core";
import { BoutonEnvoi } from "@/components/admin/BoutonEnvoi";
import { phraseHorsProgramme, type BilanDeLigne, type ProgressionChance } from "./calculs";
import { dateCourte } from "./PetitsTableaux";
import { AucuneFiche } from "./TableauSuivi";
import {
  donnerDeuxiemeChance,
  excuserSemaine,
  retirerDeuxiemeChance,
  retirerExcuseSemaine,
} from "./actions";

/**
 * La vue « Semaine » : qui est sous le minimum (l'usage principal), les gestes de
 * l'administration — excuser, donner une deuxième chance —, puis le détail
 * membres × activités.
 *
 * Aucun composant client hors `BoutonEnvoi` : chaque geste est un formulaire qui
 * envoie la valeur VOULUE à sa propre Server Action, avec la semaine d'où il part
 * pour y revenir.
 */

const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? "s" : ""}`;

const bouton =
  "rounded-full border px-4 py-1.5 text-xs transition disabled:cursor-progress";
// `qp-field` : un contour de champ à 80 % d'accent tient le 3:1 (WCAG 1.4.11) ; à 60 %, 2,45:1.
const champ = "qp-field px-3 py-1.5 text-sm";

export interface Navigation {
  precedente: string | null;
  suivante: string | null;
  courante: string | null;
}

export interface DonneesSemaine {
  lundi: string;
  /** Les activités au programme (annulées exclues), dans l'ordre. */
  activites: Occurrence[];
  bilans: BilanDeLigne[];
  /** Le motif de l'excuse de cette semaine, par fiche excusée. */
  excuses: ReadonlyMap<number, string | null>;
  /** Les deuxièmes chances DE cette semaine, par fiche. */
  chances: ReadonlyMap<number, ProgressionChance>;
  /** Les fiches qui ont une deuxième chance la semaine SUIVANTE. */
  chancesSuivantes: ReadonlySet<number>;
  /** La semaine suivante n'est pas terminée : on peut y donner une deuxième chance. */
  peutDonnerChance: boolean;
  lienComptes: string | null;
  /** « Équipe & membres », pour qui a le module `staff` ; `null` sinon. */
  lienFiches: string | null;
  navigation: Navigation;
}

/** Ce que la semaine vaut pour ce membre, en mots. */
function etat(b: BilanDeLigne, motif: string | null | undefined): { texte: string; alerte: boolean } {
  const sur = `${b.compte} / ${PRESENCES_REQUISES}`;
  switch (b.statut) {
    case "avant":
      return {
        texte: b.ligne.fiche?.arriveeLe ? `Pas encore arrivée (le ${dateCourte(b.ligne.fiche.arriveeLe)})` : "Pas encore arrivée",
        alerte: false,
      };
    case "arrivee":
      return { texte: `Semaine d'arrivée, non exigée — ${pluriel(b.compte, "activité")}`, alerte: false };
    case "excusee":
      return { texte: motif ? `Semaine excusée — ${motif}` : "Semaine excusée", alerte: false };
    case "sans-activite":
      return { texte: `Moins de ${PRESENCES_REQUISES} activités au programme : semaine non exigée`, alerte: false };
    case "a-venir":
      return { texte: `${sur} annoncées${b.sous ? " — pas encore le minimum" : " ✓"}`, alerte: false };
    case "en-cours":
      return { texte: `${sur} ${b.sous ? "— en dessous pour l'instant" : "✓ minimum atteint"}`, alerte: b.sous };
    case "jugee":
      return { texte: `${sur} ${b.sous ? "✗ sous le minimum" : "✓ minimum atteint"}`, alerte: b.sous };
  }
}

function ChampsCibles({ fiche, lundi, semaine }: { fiche: number; lundi: string; semaine: string }) {
  return (
    <>
      <input type="hidden" name="fiche" value={fiche} />
      <input type="hidden" name="lundi" value={lundi} />
      <input type="hidden" name="semaine" value={semaine} />
    </>
  );
}

const ISSUE: Record<ProgressionChance["issue"], string> = {
  "a-venir": "à venir",
  "en-cours": "en cours",
  reussie: "✓ réussie",
  echouee: "✗ échouée",
};

function LigneMembre({ b, d }: { b: BilanDeLigne; d: DonneesSemaine }) {
  const fiche = b.ligne.fiche;
  const motif = fiche ? d.excuses.get(fiche.id) : undefined;
  // Un compte sans fiche n'a pas d'obligation : on dit seulement ce qu'il a annoncé.
  const { texte, alerte } = fiche
    ? etat(b, motif)
    : { texte: `${pluriel(b.compte, "activité")} annoncée${b.compte > 1 ? "s" : ""}`, alerte: false };
  const suivante = addDays(d.lundi, 7);
  const chance = fiche ? d.chances.get(fiche.id) : undefined;
  const chanceSuivante = fiche ? d.chancesSuivantes.has(fiche.id) : false;
  // Une deuxième chance se propose à qui est sous le minimum d'une semaine
  // commencée — pas d'une semaine à venir, où personne n'est encore jugé.
  const proposerChance =
    fiche && !chanceSuivante && d.peutDonnerChance && b.sous && (b.statut === "jugee" || b.statut === "en-cours");

  return (
    <li className="flex flex-wrap items-start justify-between gap-3 p-4">
      <div className="min-w-0">
        <p className={`qp-title text-lg ${alerte ? "text-danger" : "text-ink"}`}>{b.ligne.nom}</p>
        <p className={`text-sm ${alerte ? "text-danger" : "text-mist"}`}>{texte}</p>
        {fiche && !fiche.discordUserId && (
          <p className="text-xs text-mist">
            {d.lienComptes ? (
              <Link href={d.lienComptes} className="underline underline-offset-2 hover:text-ink">
                Compte Discord non relié
              </Link>
            ) : (
              "Compte Discord non relié"
            )}
            {" : elle ne peut pas s'annoncer, ni sur le site ni sur Discord."}
          </p>
        )}
        {b.ligne.note === "sans-fiche" && (
          <p className="text-xs text-mist">
            {"Compte Discord relié à aucune fiche"}
            {d.lienComptes && (
              <>
                {" — "}
                <Link href={d.lienComptes} className="underline underline-offset-2 hover:text-ink">
                  le relier
                </Link>
              </>
            )}
          </p>
        )}
        {b.ligne.note === "fiche-desactivee" && <p className="text-xs text-mist">Fiche désactivée (partie du club ?)</p>}
        {chance && (
          <p className="mt-1 text-xs text-gold-light">
            {`Deuxième chance cette semaine : ${chance.faites}/${PRESENCES_REQUISES} faite${chance.faites > 1 ? "s" : ""}`}
            {chance.aVenir > 0 && ` (+ ${chance.aVenir} annoncée${chance.aVenir > 1 ? "s" : ""})`}
            {` — ${ISSUE[chance.issue]}`}
          </p>
        )}
        {chanceSuivante && (
          <p className="mt-1 text-xs text-gold-light">{`Deuxième chance donnée pour la semaine ${libelleSemaine(suivante)}`}</p>
        )}
      </div>

      {fiche && b.statut !== "avant" && (
        <div className="flex flex-col items-end gap-2">
          {/* Une semaine sans assez d'activités n'est exigée de personne : rien à excuser. */}
          {motif !== undefined ? (
            <form action={retirerExcuseSemaine}>
              <ChampsCibles fiche={fiche.id} lundi={d.lundi} semaine={d.lundi} />
              <BoutonEnvoi className={`${bouton} border-gold/40 text-gold-light hover:bg-gold/10`} enCours="Retrait…">
                Retirer l&apos;excuse
                <span className="sr-only">{` de ${b.ligne.nom}`}</span>
              </BoutonEnvoi>
            </form>
          ) : b.statut === "sans-activite" ? null : (
            <details className="w-64 max-w-full">
              <summary className="cursor-pointer text-right text-xs text-gold-light hover:text-ink">
                Excuser cette semaine…
                <span className="sr-only">{` (${b.ligne.nom})`}</span>
              </summary>
              <form action={excuserSemaine} className="mt-2 space-y-2">
                <ChampsCibles fiche={fiche.id} lundi={d.lundi} semaine={d.lundi} />
                <label className="block text-xs text-mist">
                  Motif (facultatif)
                  <input name="motif" maxLength={191} className={`${champ} mt-1`} placeholder="Vacances, examens…" />
                </label>
                <BoutonEnvoi className={`${bouton} border-gold/40 text-gold-light hover:bg-gold/10`} enCours="Enregistrement…">
                  Excuser la semaine
                  <span className="sr-only">{` de ${b.ligne.nom}`}</span>
                </BoutonEnvoi>
              </form>
            </details>
          )}

          {proposerChance && (
            <form action={donnerDeuxiemeChance}>
              <ChampsCibles fiche={fiche.id} lundi={suivante} semaine={d.lundi} />
              <BoutonEnvoi className={`${bouton} border-gold bg-gold text-ink hover:bg-gold-bright`}>
                Deuxième chance la semaine suivante
                <span className="sr-only">{` pour ${b.ligne.nom}`}</span>
              </BoutonEnvoi>
            </form>
          )}
          {chanceSuivante && (
            <form action={retirerDeuxiemeChance}>
              <ChampsCibles fiche={fiche.id} lundi={suivante} semaine={d.lundi} />
              <BoutonEnvoi className={`${bouton} border-danger/50 text-danger hover:bg-danger/10`} enCours="Retrait…">
                {`Retirer la deuxième chance du ${libelleCourt(suivante)}`}
                <span className="sr-only">{` de ${b.ligne.nom}`}</span>
              </BoutonEnvoi>
            </form>
          )}
          {chance && (
            <form action={retirerDeuxiemeChance}>
              <ChampsCibles fiche={fiche.id} lundi={d.lundi} semaine={d.lundi} />
              <BoutonEnvoi className={`${bouton} border-danger/50 text-danger hover:bg-danger/10`} enCours="Retrait…">
                Retirer la deuxième chance de cette semaine
                <span className="sr-only">{` de ${b.ligne.nom}`}</span>
              </BoutonEnvoi>
            </form>
          )}
        </div>
      )}
    </li>
  );
}

/** Le tableau membres × activités : une colonne par activité, groupées par jour. */
function Detail({ d }: { d: DonneesSemaine }) {
  const jours: { date: string; activites: Occurrence[] }[] = [];
  for (const o of d.activites) {
    const dernier = jours[jours.length - 1];
    if (dernier?.date === o.date) dernier.activites.push(o);
    else jours.push({ date: o.date, activites: [o] });
  }

  return (
    <div className="mt-4 overflow-x-auto rounded-xl border border-gold/20">
      <table className="w-full border-collapse text-sm">
        <caption className="sr-only">{`Présences annoncées par membre et par activité, semaine ${libelleSemaine(d.lundi)}`}</caption>
        <thead>
          <tr className="text-mist">
            <td className="sticky left-0 z-10 bg-night" />
            {jours.map((j) => (
              <th
                key={j.date}
                scope="colgroup"
                colSpan={j.activites.length}
                className="border-b border-l border-gold/20 px-2 py-1.5 text-center text-[11px] font-normal uppercase tracking-wider text-gold-light"
              >
                {`${JOURS_SEMAINE[isoDayOfWeek(j.date) - 1].slice(0, 3)}. ${Number(j.date.slice(8))}`}
              </th>
            ))}
            <td />
          </tr>
          <tr className="border-b border-gold/25 text-mist">
            <th scope="col" className="sticky left-0 z-10 bg-night px-3 py-2 text-left text-xs font-normal uppercase tracking-wider">
              Membre
            </th>
            {jours.flatMap((j) =>
              j.activites.map((o, i) => (
                <th
                  key={o.key}
                  scope="col"
                  className={`max-w-28 px-2 py-2 text-center align-bottom text-[11px] font-normal leading-tight ${i === 0 ? "border-l border-gold/20" : ""}`}
                >
                  <span className="block tabular-nums text-ink">{o.startTime}</span>
                  <span className="block">{o.title}</span>
                  <span className="sr-only">{` — ${libelleJour(o.date)}`}</span>
                </th>
              )),
            )}
            <th scope="col" className="px-3 py-2 text-center text-xs font-normal uppercase tracking-wider">
              Total
            </th>
          </tr>
        </thead>
        <tbody>
          {d.bilans.map((b) => (
            <tr key={b.ligne.cle} className="border-b border-gold/10 last:border-b-0">
              <th scope="row" className="sticky left-0 z-10 min-w-40 bg-night px-3 py-2 text-left font-normal text-ink">
                {b.ligne.nom}
                {b.ligne.note && <span className="block text-[11px] text-mist">{b.ligne.note === "sans-fiche" ? "sans fiche" : "fiche désactivée"}</span>}
                {/* Comptée (passé figé) mais sans colonne : sans cette mention, le total
                    dépasserait le nombre de ✓ sans explication. */}
                {b.horsProgramme > 0 && (
                  <span className="block text-[11px] text-mist">
                    {phraseHorsProgramme(b.horsProgramme)}
                  </span>
                )}
              </th>
              {jours.flatMap((j) =>
                j.activites.map((o, i) => (
                  <td key={o.key} className={`px-2 py-2 text-center ${i === 0 ? "border-l border-gold/20" : ""}`}>
                    {b.cles.has(o.key) ? (
                      <>
                        <span aria-hidden className="text-gold-light">✓</span>
                        <span className="sr-only">annoncée</span>
                      </>
                    ) : (
                      <span className="sr-only">non</span>
                    )}
                  </td>
                )),
              )}
              {/* Un compte sans fiche n'a pas d'obligation : son total n'est pas jugé. */}
              {b.ligne.fiche ? (
                <td className={`whitespace-nowrap px-3 py-2 text-center tabular-nums ${b.sous ? "text-danger" : "text-ink"}`}>
                  {`${b.compte}/${PRESENCES_REQUISES}`}
                  {b.sous && <span aria-hidden>{" ✗"}</span>}
                  {b.concernee && !b.sous && <span aria-hidden className="text-gold-light">{" ✓"}</span>}
                  {b.sous && <span className="sr-only"> : sous le minimum</span>}
                </td>
              ) : (
                <td className="whitespace-nowrap px-3 py-2 text-center tabular-nums text-ink">{b.compte}</td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Les comptes qui ont annoncé cette semaine sans fiche active : listés, jamais jugés. */
function ComptesSansFiche({ sansFiche, d }: { sansFiche: BilanDeLigne[]; d: DonneesSemaine }) {
  if (sansFiche.length === 0) return null;
  return (
    <section className="mt-8">
      <h3 className="qp-overline border-b border-gold/25 pb-2">{`Comptes sans fiche active — ${sansFiche.length}`}</h3>
      <p className="mt-2 text-xs text-mist">
        Ces comptes Discord ont annoncé des présences cette semaine sans être reliés à une fiche active : elles
        ne comptent dans l&apos;obligation de personne tant que le compte n&apos;est pas relié.
      </p>
      <ul className="qp-card mt-4 divide-y divide-gold/10">
        {sansFiche.map((b) => (
          <LigneMembre key={b.ligne.cle} b={b} d={d} />
        ))}
      </ul>
    </section>
  );
}

export function VueSemaine({ d }: { d: DonneesSemaine }) {
  // L'obligation est celle des MEMBRES, donc des fiches : un compte sans fiche
  // active a sa propre section, et n'entre dans aucun compte du résumé.
  const fiches = d.bilans.filter((b) => b.ligne.fiche);
  const concernees = fiches.filter((b) => b.concernee);
  const sous = fiches.filter((b) => b.sous);
  const autres = fiches.filter((b) => !b.sous);
  const sansFiche = d.bilans.filter((b) => !b.ligne.fiche);
  const nav = "qp-btn !px-4 !py-1.5 !text-xs";

  // Aucune fiche active (après la remise à zéro, avant les premières admissions) :
  // le résumé affichait « Sous le minimum — 0 », puis « Personne : toutes les
  // membres concernées ont leurs 2 activités », au-dessus d'une grille réduite à
  // ses en-têtes (constaté en revue). Le même état vide que le tableau.
  const corps =
    fiches.length === 0 ? (
      <>
        <AucuneFiche lienFiches={d.lienFiches} />
        <ComptesSansFiche sansFiche={sansFiche} d={d} />
      </>
    ) : d.activites.length === 0 ? (
      <p className="mt-6 rounded-xl border border-dashed border-gold/25 p-8 text-center text-sm text-mist">
        Aucune activité au programme cette semaine : personne ne peut s&apos;y annoncer, et elle ne compte dans
        l&apos;obligation de personne.
      </p>
    ) : null;

  return (
    <div className="mt-6">
      <nav aria-label="Semaines" className="flex flex-wrap items-center justify-between gap-3">
        {d.navigation.precedente ? (
          <Link href={d.navigation.precedente} scroll={false} className={nav}>
            ← Précédente
          </Link>
        ) : (
          <span />
        )}
        <div className="text-center">
          <h2 className="qp-title text-2xl text-ink">{`Semaine ${libelleSemaine(d.lundi)}`}</h2>
          {d.navigation.courante && (
            <Link href={d.navigation.courante} scroll={false} className="text-xs text-gold-light underline underline-offset-4">
              Revenir à cette semaine
            </Link>
          )}
        </div>
        {d.navigation.suivante ? (
          <Link href={d.navigation.suivante} scroll={false} className={nav}>
            Suivante →
          </Link>
        ) : (
          <span />
        )}
      </nav>

      {corps ?? (
        <>
          <dl className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              { libelle: "Membres", valeur: fiches.length },
              { libelle: `Ont atteint ${PRESENCES_REQUISES}`, valeur: concernees.length - sous.length },
              { libelle: "En dessous", valeur: sous.length, alerte: true },
              { libelle: "Non concernées", valeur: fiches.length - concernees.length },
            ].map((s) => (
              <div key={s.libelle} className="rounded-xl border border-gold/20 p-4">
                <dt className="text-[11px] uppercase tracking-wider text-mist">{s.libelle}</dt>
                <dd className={`qp-title mt-1 text-3xl tabular-nums ${s.alerte && s.valeur > 0 ? "text-danger" : "text-ink"}`}>
                  {s.valeur}
                </dd>
              </div>
            ))}
          </dl>
          <p className="mt-2 text-xs text-mist">
            {`${pluriel(d.activites.length, "activité")} au programme. Non concernées : pas encore arrivées, semaine d'arrivée, semaine excusée.`}
            {d.activites.length < PRESENCES_REQUISES && ` Moins de ${PRESENCES_REQUISES} activités : la semaine n'est exigée de personne.`}
          </p>

          <section className="mt-8">
            <h3 className="qp-overline border-b border-gold/25 pb-2">{`Sous le minimum — ${sous.length}`}</h3>
            {sous.length === 0 ? (
              <p className="mt-4 text-sm text-mist">
                {concernees.length === 0
                  ? "Personne : cette semaine n'est exigée d'aucune membre (voir « Non concernées »)."
                  : `Personne : toutes les membres concernées ont leurs ${PRESENCES_REQUISES} activités.`}
              </p>
            ) : (
              <ul className="qp-card mt-4 divide-y divide-gold/10">
                {sous.map((b) => (
                  <LigneMembre key={b.ligne.cle} b={b} d={d} />
                ))}
              </ul>
            )}
          </section>

          {autres.length > 0 && (
            <section className="mt-8">
              <h3 className="qp-overline border-b border-gold/25 pb-2">{`Les autres membres — ${autres.length}`}</h3>
              <ul className="qp-card mt-4 divide-y divide-gold/10">
                {autres.map((b) => (
                  <LigneMembre key={b.ligne.cle} b={b} d={d} />
                ))}
              </ul>
            </section>
          )}

          <ComptesSansFiche sansFiche={sansFiche} d={d} />

          <section className="mt-8">
            <h3 className="qp-overline border-b border-gold/25 pb-2">Qui vient à quoi</h3>
            <p className="mt-2 text-xs text-mist">
              Les séances annulées n&apos;apparaissent pas : les présences qui y étaient annoncées ne comptent plus. Une
              présence faite sur une activité retirée du programme depuis compte toujours : elle n&apos;a pas de colonne,
              et la ligne le signale.
            </p>
            <Detail d={d} />
          </section>
        </>
      )}
    </div>
  );
}
