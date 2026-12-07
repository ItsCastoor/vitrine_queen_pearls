import { addDays, estDateISO, mondayOf } from "@/lib/dates";
import { PRESENCES_REQUISES, activitesRetireesDuPasse, comptesParSemaine, type Presence, type ProgrammeSemaine } from "./core";
import type { Occurrence } from "@/lib/schedule/core";

/**
 * Le tableau de suivi des présences (admin) — règles PURES, `npm run test:presences`.
 *
 * Inspiré du tableau que tenait le club d'une amie (« Présence Activités ») : une
 * ligne par membre, une colonne par semaine avec le nombre d'activités, « arrivée »
 * la semaine d'arrivée, « abs » pour une semaine excusée, un total ; à côté, les
 * membres en essai, les deuxièmes chances, les recalées et celles qui ont quitté.
 *
 * Une semaine n'est EXIGÉE (2 activités) que si elle est terminée ou en cours, après
 * la semaine d'arrivée, et non excusée. La semaine en cours n'est pas encore jugée :
 * elle s'affiche « en cours », jamais comme un échec.
 */

export type StatutSemaine =
  /** Avant la semaine d'arrivée : rien à montrer. */
  | "avant"
  /** Moins de 2 activités au programme : l'obligation ne peut pas s'y remplir, elle n'est pas exigée. */
  | "sans-activite"
  /** La semaine d'arrivée : pas exigée (semaine entamée), ses présences s'affichent. */
  | "arrivee"
  /** Excusée par l'admin (« abs ») : pas exigée. */
  | "excusee"
  /** Pas encore commencée : rien d'exigé, les présences déjà annoncées s'affichent. */
  | "a-venir"
  /** En cours : exigée, mais pas encore jugée. */
  | "en-cours"
  /** Terminée et exigée : réussie ou manquée. */
  | "jugee";

export interface CaseSemaine {
  lundi: string;
  statut: StatutSemaine;
  compte: number;
  /** Seulement pour une semaine jugée ; `null` sinon. */
  atteint: boolean | null;
}

export interface SuiviMembre {
  cases: CaseSemaine[];
  /** Présences sur les semaines exigées (jugées + en cours). */
  total: number;
  /** Ce qu'elles demandaient : 2 × le nombre de ces semaines. */
  attendu: number;
  /** Semaines JUGÉES sous le minimum. */
  manquees: number;
}

export function suiviMembre(p: {
  lundis: readonly string[];
  aujourdHui: string;
  /** Jour d'arrivée, ou `null` si inconnu (aucune semaine n'est alors écartée). */
  arriveeLe: string | null;
  /** Les lundis des semaines excusées. */
  excusees: ReadonlySet<string>;
  /** Nombre de présences par lundi (voir `comptesParSemaine`, avec le passé figé). */
  comptes: ReadonlyMap<string, number>;
  /**
   * Les lundis des semaines dont le programme compte moins de 2 activités
   * (`semainesSansObligation`) : jamais exigées. Sans cela, une semaine de fermeture
   * du club se lisait « 0 ✗ » pour tout le monde.
   */
  sansObligation?: ReadonlySet<string>;
}): SuiviMembre {
  const courant = mondayOf(p.aujourdHui);
  const arrivee = p.arriveeLe ? mondayOf(p.arriveeLe) : null;
  let total = 0;
  let exigees = 0;
  let manquees = 0;
  const cases = p.lundis.map((lundi): CaseSemaine => {
    const compte = p.comptes.get(lundi) ?? 0;
    let statut: StatutSemaine;
    if (arrivee && lundi < arrivee) statut = "avant";
    else if (arrivee && lundi === arrivee) statut = "arrivee";
    else if (p.excusees.has(lundi)) statut = "excusee";
    else if (p.sansObligation?.has(lundi)) statut = "sans-activite";
    else if (lundi > courant) statut = "a-venir";
    else if (lundi === courant) statut = "en-cours";
    else statut = "jugee";

    if (statut === "en-cours" || statut === "jugee") {
      exigees++;
      total += compte;
    }
    const atteint = statut === "jugee" ? compte >= PRESENCES_REQUISES : null;
    if (atteint === false) manquees++;
    return { lundi, statut, compte, atteint };
  });
  return { cases, total, attendu: exigees * PRESENCES_REQUISES, manquees };
}

export type IssueChance = "a-venir" | "en-cours" | "reussie" | "echouee";

/**
 * L'issue d'une deuxième chance : réussie dès que les 2 activités sont faites (même
 * avant la fin de la semaine), échouée si la semaine s'est terminée sans, sinon en
 * cours ou à venir.
 *
 * `compte` = les présences sur des activités DÉJÀ COMMENCÉES : une présence annoncée
 * pour samedi ne prouve rien le mardi, et la chance se dirait « réussie » trop tôt.
 */
export function issueDeuxiemeChance(lundi: string, aujourdHui: string, compte: number): IssueChance {
  if (compte >= PRESENCES_REQUISES) return "reussie";
  const courant = mondayOf(aujourdHui);
  if (lundi > courant) return "a-venir";
  if (lundi === courant) return "en-cours";
  return "echouee";
}

/** En période d'essai aujourd'hui ? (jusqu'au jour de fin inclus) */
export function enEssai(essaiJusquAu: string | null | undefined, aujourdHui: string): boolean {
  return !!essaiJusquAu && aujourdHui <= essaiJusquAu;
}

/** L'essai d'une nouvelle venue : une semaine, le jour de son arrivée compris. */
export const DUREE_ESSAI_JOURS = 7;

/**
 * Le dernier jour (INCLUS, comme `essaiJusquAu`) de l'essai d'une personne arrivée ce
 * jour-là : arrivée le 30/10, essai jusqu'au 05/11 — sept jours en comptant le 30.
 *
 * `null` quand la date ne désigne aucun jour, ou quand l'essai déborderait du calendrier
 * (« 9999-12-31 » + 6 jours s'écrit « +010000-01-06 », qu'aucune colonne `date` n'accepte) :
 * mieux vaut ne pas poser d'essai que d'en écrire un que la base refuserait.
 */
export function finDEssaiParDefaut(arriveeLe: string): string | null {
  if (!estDateISO(arriveeLe)) return null;
  const fin = addDays(arriveeLe, DUREE_ESSAI_JOURS - 1);
  return estDateISO(fin) ? fin : null;
}

/** Les départs possibles d'une fiche. Une fiche partie est désactivée (plus de connexion, plus sur le site). */
export const DEPARTS = [
  { id: "quitte", libelle: "A quitté le club" },
  { id: "recalee", libelle: "Recalée (essai non validé)" },
] as const;

export type DepartId = (typeof DEPARTS)[number]["id"];

export function estDepart(v: unknown): v is DepartId {
  return typeof v === "string" && DEPARTS.some((d) => d.id === v);
}

/**
 * Les semaines dont le programme compte moins de `PRESENCES_REQUISES` activités : on
 * ne peut pas y remplir l'obligation, elle n'y est donc exigée de personne.
 *
 * `retirees` : les activités d'une semaine PASSÉE qui ont eu lieu puis ont quitté le
 * programme (`activitesRetireesDuPasse`) : elles comptent, sinon mettre un créneau au
 * repos après coup changerait le verdict des semaines déjà jugées.
 */
export function semainesSansObligation(
  lundis: readonly string[],
  activitesParSemaine: ReadonlyMap<string, readonly Occurrence[]>,
  retirees?: ReadonlyMap<string, ReadonlySet<string>>,
): Set<string> {
  return new Set(
    lundis.filter((l) => (activitesParSemaine.get(l)?.length ?? 0) + (retirees?.get(l)?.size ?? 0) < PRESENCES_REQUISES),
  );
}

/**
 * Ce que dit, en mots, le statut d'une semaine NON exigée — pour le membre et le bot,
 * qui doivent dire la même chose que le tableau de l'admin. `null` pour une semaine
 * exigée (en cours ou jugée) : c'est alors le compteur qui parle.
 */
export function motDuStatut(statut: StatutSemaine): string | null {
  switch (statut) {
    case "avant":
      return "Pas encore arrivée au club : semaine non exigée";
    case "arrivee":
      return "Semaine d'arrivée : pas exigée";
    case "excusee":
      return "Semaine excusée par l'encadrement : pas exigée";
    case "sans-activite":
      return `Moins de ${PRESENCES_REQUISES} activités au programme : semaine non exigée`;
    case "a-venir":
      return null;
    default:
      return null;
  }
}

/**
 * Le suivi d'UNE personne, tel que le jugent l'admin (tableau, vue Semaine), l'espace
 * membre (compteur, graphiques) et le bot — tous par CETTE fonction, pour que la même
 * semaine ne reçoive jamais deux verdicts (constaté en revue : l'admin disait « non
 * exigée », le membre « en dessous du minimum », le bot « il en manquait 2 »).
 *
 * Ses présences sont comptées contre le programme de chaque semaine, passé figé
 * (`PasseFige` : une présence faite compte encore si son créneau a disparu depuis) ;
 * les semaines de moins de 2 activités ne sont pas exigées (celles qui ont eu lieu
 * puis quitté le programme comptent, d'après `presencesDeTous`) ; l'arrivée et les
 * semaines excusées viennent de sa fiche — `null` et vide pour un compte sans fiche
 * active, comme dans le tableau de l'admin.
 */
export function suiviDesSemaines(p: {
  lundis: readonly string[];
  aujourdHui: string;
  arriveeLe: string | null;
  excusees: ReadonlySet<string>;
  /** Lundi → programme de la semaine (`programmeDeLaSemaine`) ; chaque lundi demandé doit y figurer. */
  programmes: ReadonlyMap<string, ProgrammeSemaine>;
  presences: readonly Pick<Presence, "occurrenceKey" | "date">[];
  /**
   * Les présences de TOUT LE MONDE sur ces semaines (`presencesEntre`) : elles disent
   * quelles activités ont eu lieu avant de quitter le programme. Le verdict d'une
   * semaine ne doit pas dépendre de qui le regarde : à défaut, ses seules présences.
   */
  presencesDeTous?: readonly Pick<Presence, "occurrenceKey" | "date">[];
}): SuiviMembre {
  const activites = new Map(p.lundis.map((l) => [l, p.programmes.get(l)?.activites ?? []]));
  const annulees = new Map(p.lundis.map((l) => [l, p.programmes.get(l)?.annulees ?? new Set<string>()]));
  const comptes = comptesParSemaine(p.lundis, activites, p.presences, { aujourdHui: p.aujourdHui, annuleesParSemaine: annulees });
  const retirees = new Map(
    p.lundis.map((l) => [
      l,
      activitesRetireesDuPasse(l, { activites: activites.get(l) ?? [], annulees: annulees.get(l) ?? new Set() }, p.presencesDeTous ?? p.presences, p.aujourdHui),
    ]),
  );
  return suiviMembre({
    lundis: p.lundis,
    aujourdHui: p.aujourdHui,
    arriveeLe: p.arriveeLe,
    excusees: p.excusees,
    comptes: new Map(comptes.map((c) => [c.lundi, c.compte])),
    sansObligation: semainesSansObligation(p.lundis, activites, retirees),
  });
}

/** La semaine est-elle demandée à la personne (à venir, en cours ou jugée) ? */
export function estExigee(statut: StatutSemaine): boolean {
  return statut === "a-venir" || statut === "en-cours" || statut === "jugee";
}
