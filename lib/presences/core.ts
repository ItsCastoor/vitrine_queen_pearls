import { addDays, lundiDemande, mondayOf, type InstantIci } from "@/lib/dates";
import type { DaySchedule, Occurrence } from "@/lib/schedule/core";
import type { Validation } from "@/lib/types";

/**
 * Présences : les règles, sans base, sans Next, sans Discord (`npm run test:presences`).
 *
 * Depuis octobre 2026 (le club recommence), on n'annonce plus ses ABSENCES : on
 * annonce les activités auxquelles on VIENT. Chaque membre doit en suivre au moins
 * deux par semaine (lundi → dimanche) ; l'obligation est un COMPTEUR, rien n'est
 * bloqué ni relancé (choix du club).
 *
 * Une présence désigne une OCCURRENCE de l'emploi du temps par sa clé
 * (`Occurrence.key` : `slot-<id>-<date>`, `extra-<id>`, `event-<id>`), qui ne bouge
 * ni à l'annulation, ni à la modification, ni au rétablissement d'une séance. Le
 * site, le bot et l'admin passent TOUS par ces fonctions : une règle recopiée de
 * deux côtés finit par diverger.
 */

/** Le minimum d'activités par semaine. */
export const PRESENCES_REQUISES = 2;

/** Jusqu'où l'on peut naviguer, en semaines, autour de la semaine courante. */
export const SEMAINES_PASSEES_MAX = 26;
export const SEMAINES_FUTURES_MAX = 8;

export interface Presence {
  id: number;
  /** En CHAÎNE (17 à 20 chiffres) : c'est lui qui rattache la présence à une fiche. */
  discordUserId: string;
  /** Pseudo au moment de l'annonce : le seul nom d'un compte qui n'a pas de fiche. */
  discordUsername: string;
  occurrenceKey: string;
  /** Jour de l'activité, « YYYY-MM-DD » : sert à lire une semaine d'un coup. */
  date: string;
}

/** La catégorie « Repos » de l'emploi du temps : un jour sans activité, affiché comme tel. */
const REPOS = "repos";

/**
 * Un « Repos » n'est pas une activité : on ne s'y annonce pas, il ne compte pas, et
 * aucun rappel ne l'annonce. LE critère, pour le site, le bot, l'admin et le rappel :
 * le recopier en `category !== "repos"` ailleurs, c'est lui permettre de diverger.
 */
export function estRepos(o: Pick<Occurrence, "category">): boolean {
  return o.category === REPOS;
}

/**
 * Les activités de la semaine où l'on peut s'annoncer : toutes les occurrences NON
 * annulées (créneaux, activités ponctuelles, événements), dans l'ordre du jour et
 * de l'heure. Une séance annulée ne compte pas — ni pour s'y inscrire, ni dans le
 * compteur de celles qui s'y étaient annoncées. Un « Repos » n'est pas une
 * activité : « venir » à un jour de repos aurait compté dans les deux obligatoires.
 */
export function activitesDeLaSemaine(semaine: readonly DaySchedule[]): Occurrence[] {
  return semaine
    .flatMap((j) => j.occurrences)
    .filter((o) => !o.cancelled && !estRepos(o))
    .sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime) || a.key.localeCompare(b.key));
}

/**
 * L'activité a-t-elle commencé ? Comparé au jour et à l'heure DE PARIS (`maintenantIci`) :
 * une heure au mur se compare à une heure au mur. Commencée, la présence ne se change
 * plus — sinon le compteur se rattraperait après coup.
 */
export function commencee(o: Pick<Occurrence, "date" | "startTime">, maintenant: InstantIci): boolean {
  if (o.date !== maintenant.date) return o.date < maintenant.date;
  return o.startTime <= maintenant.heure;
}

/**
 * Ce qu'il faut savoir du PASSÉ d'une semaine pour le juger sans le réécrire : la
 * semaine (son lundi), le jour courant, et les clés des occurrences ANNULÉES.
 *
 * Le programme d'une semaine passée se RECALCULE depuis les créneaux d'aujourd'hui
 * (l'emploi du temps n'a pas d'historique) : mettre un créneau « au repos », le
 * déplacer, le passer en « Repos » ou le supprimer le faisait disparaître des
 * semaines passées, et les présences qui y avaient été faites cessaient de compter —
 * une semaine jugée réussie basculait en échec, des semaines après (constaté en
 * revue). Avec ce contexte, une présence sur un jour PASSÉ compte tant que son
 * activité n'a pas été ANNULÉE : elle a été annoncée quand l'activité existait et
 * n'avait pas commencé (`verifierBascule`, `changementsPresences`), elle a donc eu
 * lieu. Seule une annulation la fait sortir du compte.
 */
export interface PasseFige {
  lundi: string;
  aujourdHui: string;
  /** Les clés des occurrences annulées de la semaine (`annuleesDeLaSemaine`). */
  annulees: ReadonlySet<string>;
}

/** Les clés des occurrences ANNULÉES d'une semaine (le programme brut, annulations comprises). */
export function annuleesDeLaSemaine(semaine: readonly DaySchedule[]): Set<string> {
  return new Set(semaine.flatMap((j) => j.occurrences).filter((o) => o.cancelled).map((o) => o.key));
}

/**
 * Ce que les règles retiennent d'une semaine de l'emploi du temps : ses activités
 * (`activitesDeLaSemaine`) et ses séances annulées (`annuleesDeLaSemaine`), ce
 * qu'il faut pour la juger sans réécrire son passé (`PasseFige`).
 */
export interface ProgrammeSemaine {
  activites: Occurrence[];
  annulees: Set<string>;
}

export function programmeDeLaSemaine(semaine: readonly DaySchedule[]): ProgrammeSemaine {
  return { activites: activitesDeLaSemaine(semaine), annulees: annuleesDeLaSemaine(semaine) };
}

/**
 * Les clés des activités qui ont EU LIEU cette semaine-là (jour passé, non annulées)
 * mais ne sont plus au programme recalculé — créneau mis au repos, déplacé, passé en
 * « Repos » ou supprimé depuis — d'après les présences de TOUT LE MONDE.
 *
 * Elles servent à dire combien d'activités comptait la semaine : sans elles, une
 * semaine qui avait 2 activités et à laquelle on en retire une depuis passe sous le
 * minimum, et son verdict (✓ ou ✗) devient « non exigée » (constaté en revue). Il faut
 * les présences de tous et pas seulement celles d'une personne : le verdict d'une
 * semaine ne doit pas dépendre de qui le regarde.
 */
export function activitesRetireesDuPasse(
  lundi: string,
  programme: Pick<ProgrammeSemaine, "activites" | "annulees">,
  presences: readonly (Pick<Presence, "occurrenceKey"> & Partial<Pick<Presence, "date">>)[],
  aujourdHui: string,
): Set<string> {
  const dimanche = addDays(lundi, 6);
  const auProgramme = new Set(programme.activites.map((o) => o.key));
  const retirees = new Set<string>();
  for (const p of presences) {
    if (!p.date || p.date < lundi || p.date > dimanche || p.date >= aujourdHui) continue;
    if (auProgramme.has(p.occurrenceKey) || programme.annulees.has(p.occurrenceKey)) continue;
    retirees.add(p.occurrenceKey);
  }
  return retirees;
}

export interface BilanSemaine {
  /** Présences qui comptent : sur des activités au programme, ou faites un jour passé (`PasseFige`). */
  compte: number;
  requis: number;
  atteint: boolean;
  /** Combien il en manque pour atteindre le minimum (0 si atteint). */
  manquent: number;
  /** Les clés des activités où la personne est annoncée. */
  cles: Set<string>;
}

/**
 * Le bilan d'UNE personne sur la semaine.
 *
 * Comptent ses présences sur des activités au programme de la semaine (une séance
 * annulée, ou d'une autre semaine, ne compte pas). Avec `passe` (tout écran qui
 * JUGE une semaine passée : suivi de l'admin, graphiques, compteur, bot), comptent
 * AUSSI ses présences d'un jour passé de cette semaine dont l'activité a disparu du
 * programme sans être annulée — voir `PasseFige`. Il faut alors la `date` des présences.
 */
export function bilanSemaine(
  activites: readonly Occurrence[],
  presences: readonly (Pick<Presence, "occurrenceKey"> & Partial<Pick<Presence, "date">>)[],
  passe?: PasseFige,
): BilanSemaine {
  const auProgramme = new Set(activites.map((o) => o.key));
  const cles = new Set(presences.map((p) => p.occurrenceKey).filter((k) => auProgramme.has(k)));
  if (passe) {
    const dimanche = addDays(passe.lundi, 6);
    for (const p of presences) {
      if (!p.date || p.date < passe.lundi || p.date > dimanche) continue;
      if (p.date >= passe.aujourdHui || passe.annulees.has(p.occurrenceKey)) continue;
      cles.add(p.occurrenceKey);
    }
  }
  const compte = cles.size;
  return {
    compte,
    requis: PRESENCES_REQUISES,
    atteint: compte >= PRESENCES_REQUISES,
    manquent: Math.max(0, PRESENCES_REQUISES - compte),
    cles,
  };
}

/**
 * Vérifie une bascule (s'annoncer / se retirer) sur une activité, depuis le site.
 *
 * La clé vient d'un formulaire — un POST se fabrique à la main — et ne vaut donc
 * rien tant qu'elle ne désigne pas une activité de la semaine, au programme et pas
 * encore commencée. Le message est affichable tel quel.
 */
export function verifierBascule(
  activites: readonly Occurrence[],
  cle: unknown,
  maintenant: InstantIci,
): Validation<Occurrence> {
  const o = typeof cle === "string" ? activites.find((a) => a.key === cle) : undefined;
  if (!o) return { ok: false, erreur: "Cette activité n'est plus au programme de la semaine. Recharge la page." };
  if (commencee(o, maintenant)) {
    return { ok: false, erreur: "Cette activité a déjà commencé : ta présence ne se change plus." };
  }
  return { ok: true, valeur: o };
}

export interface Changements {
  /** Les activités où annoncer la personne. */
  ajouter: Occurrence[];
  /** Les clés où la retirer. */
  retirer: string[];
}

/**
 * Ce qu'il faut écrire pour que les présences MODIFIABLES de la semaine soient
 * exactement `choisies` — le menu à choix multiples du bot renvoie la liste
 * complète, pas une bascule.
 *
 * Seules les activités au programme et pas encore commencées bougent : une clé
 * choisie qui n'en fait pas partie est ignorée (un menu resté ouvert pendant qu'une
 * séance commençait), et une présence sur une activité commencée n'est jamais
 * retirée, même absente du choix — le menu ne la propose plus.
 */
export function changementsPresences(
  activites: readonly Occurrence[],
  actuelles: readonly Pick<Presence, "occurrenceKey">[],
  choisies: readonly string[],
  maintenant: InstantIci,
): Changements {
  const modifiables = activites.filter((o) => !commencee(o, maintenant));
  const deja = new Set(actuelles.map((p) => p.occurrenceKey));
  const voulues = new Set(choisies);
  return {
    ajouter: modifiables.filter((o) => voulues.has(o.key) && !deja.has(o.key)),
    retirer: modifiables.filter((o) => !voulues.has(o.key) && deja.has(o.key)).map((o) => o.key),
  };
}

/**
 * La semaine demandée par une adresse (`?semaine=`), ramenée à son lundi et bornée
 * autour de la semaine courante. Passe par `lundiDemande` (AGENTS.md : jamais un
 * simple test de forme) ; hors bornes ou illisible, c'est la semaine courante.
 */
export function semaineDemandee(v: unknown, aujourdHui: string): string {
  const courant = mondayOf(aujourdHui);
  const lundi = lundiDemande(v);
  if (!lundi) return courant;
  if (lundi < addDays(courant, -7 * SEMAINES_PASSEES_MAX)) return courant;
  if (lundi > addDays(courant, 7 * SEMAINES_FUTURES_MAX)) return courant;
  return lundi;
}

/** Les lundis des `n` dernières semaines, la plus ancienne d'abord, la courante comprise. */
export function semainesGlissantes(aujourdHui: string, n: number): string[] {
  const courant = mondayOf(aujourdHui);
  return Array.from({ length: n }, (_, i) => addDays(courant, -7 * (n - 1 - i)));
}

/**
 * Le nombre de présences d'une personne par semaine, sur des semaines données,
 * d'après le programme de chacune (`activitesParSemaine` : lundi → activités) —
 * même règle que `bilanSemaine`, une semaine après l'autre.
 */
export function comptesParSemaine(
  lundis: readonly string[],
  activitesParSemaine: ReadonlyMap<string, readonly Occurrence[]>,
  presences: readonly (Pick<Presence, "occurrenceKey"> & Partial<Pick<Presence, "date">>)[],
  /** Pour figer le passé (`PasseFige`) : le jour courant et les annulations de chaque semaine. */
  passe?: { aujourdHui: string; annuleesParSemaine: ReadonlyMap<string, ReadonlySet<string>> },
): { lundi: string; compte: number; atteint: boolean }[] {
  return lundis.map((lundi) => {
    const b = bilanSemaine(
      activitesParSemaine.get(lundi) ?? [],
      presences,
      passe ? { lundi, aujourdHui: passe.aujourdHui, annulees: passe.annuleesParSemaine.get(lundi) ?? new Set() } : undefined,
    );
    return { lundi, compte: b.compte, atteint: b.atteint };
  });
}
