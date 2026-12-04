import { addDays, lundiDemande, mondayOf, type InstantIci } from "@/lib/dates";
import {
  PRESENCES_REQUISES,
  SEMAINES_FUTURES_MAX,
  bilanSemaine,
  commencee,
  type Presence,
  type ProgrammeSemaine,
} from "@/lib/presences/core";
import {
  enEssai,
  estExigee,
  issueDeuxiemeChance,
  suiviDesSemaines,
  type IssueChance,
  type StatutSemaine,
} from "@/lib/presences/suivi";
import type { FicheSuivi } from "@/lib/presences/suivi-queries";
import type { LigneDuTableau } from "./TableauSuivi";

/**
 * L'écran des présences de l'admin, sans base ni Next : qui figure dans les
 * tableaux, ce que dit chaque case, les deuxièmes chances et les périodes d'essai.
 * Testé par `npm run test:fiches` (`scripts/test-fiches-discord.ts`).
 *
 * Les règles elles-mêmes (compteur, semaine exigée, passé figé, issue d'une
 * deuxième chance) viennent de `lib/presences/core.ts` et `suivi.ts` : ce module ne
 * fait que les appliquer ligne par ligne, sans en recopier aucune. Les semaines se
 * jugent par `suiviDesSemaines`, comme dans l'espace membre et le bot.
 */

/** Le programme de chaque semaine chargée (`programmesDesSemaines`) : lundi → activités et annulations. */
export type Programmes = ReadonlyMap<string, ProgrammeSemaine>;

/** Le programme d'une semaine, vide si elle n'a pas été chargée. */
export function programmeDe(programmes: Programmes, lundi: string): ProgrammeSemaine {
  return programmes.get(lundi) ?? { activites: [], annulees: new Set() };
}

/** Jusqu'où remonter l'historique du tableau, et le compte d'un essai. */
export const SEMAINES_D_HISTORIQUE = 52;

/* ─── Les lignes ──────────────────────────────────────────────────────────── */

export interface LigneSuivi {
  /** `fiche-<id>` ou `compte-<id Discord>` : clé de rendu. */
  cle: string;
  /** La fiche ACTIVE de la ligne, ou `null` pour un compte qu'aucune fiche active ne porte. */
  fiche: FicheSuivi | null;
  nom: string;
  discordUserId: string | null;
  /**
   * Pour un compte sans fiche active : `sans-fiche` (relié à aucune fiche), ou
   * `fiche-desactivee` (sa fiche est désactivée — partie du club, ou masquée).
   */
  note: "sans-fiche" | "fiche-desactivee" | null;
}

/** Les présences de chaque compte. */
export function presencesParCompte(presences: readonly Presence[]): Map<string, Presence[]> {
  const parCompte = new Map<string, Presence[]>();
  for (const p of presences) {
    const liste = parCompte.get(p.discordUserId);
    if (liste) liste.push(p);
    else parCompte.set(p.discordUserId, [p]);
  }
  return parCompte;
}

/**
 * Les lignes d'un tableau : les fiches ACTIVES dans l'ordre reçu (celui du site,
 * `triOrdonne`), puis — si `presences` en contient — les comptes qui ont annoncé
 * sans être portés par une fiche active, par ordre alphabétique. Un tel compte est
 * nommé d'après sa fiche désactivée s'il en a une, sinon sous son DERNIER pseudo :
 * le seul nom qu'on lui connaisse.
 *
 * Une fiche active sans compte relié garde sa ligne (vide) : c'est précisément
 * elle qu'il faut voir, puisqu'elle ne peut pas s'annoncer.
 */
export function lignesDuSuivi(fiches: readonly FicheSuivi[], presences: readonly Presence[]): LigneSuivi[] {
  const actives = fiches.filter((f) => f.active);
  const comptesActifs = new Set(actives.map((f) => f.discordUserId).filter((id): id is string => !!id));
  const ficheDuCompte = new Map(
    fiches.filter((f) => f.discordUserId).map((f) => [f.discordUserId as string, f]),
  );

  const lignes: LigneSuivi[] = actives.map((f) => ({
    cle: `fiche-${f.id}`,
    fiche: f,
    nom: f.nom,
    discordUserId: f.discordUserId,
    note: null,
  }));

  // Le dernier pseudo : celui de la présence la plus récemment enregistrée.
  const dernier = new Map<string, Presence>();
  for (const p of presences) {
    if (comptesActifs.has(p.discordUserId)) continue;
    const vu = dernier.get(p.discordUserId);
    if (!vu || p.id > vu.id) dernier.set(p.discordUserId, p);
  }
  const autres: LigneSuivi[] = [...dernier.values()].map((p) => {
    const desactivee = ficheDuCompte.get(p.discordUserId);
    return {
      cle: `compte-${p.discordUserId}`,
      fiche: null,
      nom: desactivee?.nom ?? p.discordUsername,
      discordUserId: p.discordUserId,
      note: desactivee ? "fiche-desactivee" : "sans-fiche",
    };
  });
  autres.sort((a, b) => a.nom.localeCompare(b.nom, "fr") || a.cle.localeCompare(b.cle));
  return [...lignes, ...autres];
}

/** La mention d'une ligne de la grille dont `n` présences comptent sans colonne (`BilanDeLigne.horsProgramme`). */
export function phraseHorsProgramme(n: number): string {
  return `+ ${n} présence${n > 1 ? "s" : ""} faite${n > 1 ? "s" : ""} sur ${n > 1 ? "des activités retirées" : "une activité retirée"} du programme depuis`;
}

/**
 * Le suivi de chaque ligne d'un tableau (membres × semaines), jugé par
 * `suiviDesSemaines` — le même juge que l'espace membre et le bot : passé figé,
 * semaines sans activité, arrivée, excuses.
 *
 * `parCompte` : les présences de TOUT LE MONDE, par compte. Elles disent quelles
 * activités ont eu lieu avant de quitter le programme, et c'est ce qui garde le
 * verdict d'une semaine de 2 activités dont l'une a été mise au repos depuis : sans
 * elles, ✓ comme ✗ y devenaient « – » (constaté en revue). Ce module est pur, et
 * `npm run test:fiches` couvre cet appel-là, celui des pages.
 */
export function lignesDuTableau(p: {
  lignes: readonly LigneSuivi[];
  lundis: readonly string[];
  aujourdHui: string;
  excuses: ReadonlyMap<number, ReadonlySet<string>>;
  programmes: Programmes;
  parCompte: ReadonlyMap<string, readonly Presence[]>;
}): LigneDuTableau[] {
  const presencesDeTous = [...p.parCompte.values()].flat();
  return p.lignes.map((ligne) => ({
    ligne,
    suivi: suiviDesSemaines({
      lundis: p.lundis,
      aujourdHui: p.aujourdHui,
      arriveeLe: ligne.fiche?.arriveeLe ?? null,
      excusees: (ligne.fiche && p.excuses.get(ligne.fiche.id)) || new Set<string>(),
      programmes: p.programmes,
      presences: (ligne.discordUserId && p.parCompte.get(ligne.discordUserId)) || [],
      presencesDeTous,
    }),
    enEssai: !!ligne.fiche && enEssai(ligne.fiche.essaiJusquAu, p.aujourdHui),
  }));
}

/* ─── La vue « Semaine » ──────────────────────────────────────────────────── */

export interface BilanDeLigne {
  ligne: LigneSuivi;
  statut: StatutSemaine;
  compte: number;
  /** Les activités de la semaine où la personne est annoncée (et celles faites puis retirées du programme). */
  cles: Set<string>;
  /**
   * Parmi `cles`, celles qui ne sont plus au programme : faites un jour passé, sur
   * un créneau retiré, déplacé ou mis au repos depuis. Elles comptent (passé figé)
   * mais n'ont pas de colonne dans la grille : l'écran doit le dire.
   */
  horsProgramme: number;
  /** La semaine lui est demandée (pas avant son arrivée, ni sa semaine d'arrivée, ni excusée, ni sans activité). */
  concernee: boolean;
  /** Concernée, et moins de 2 activités (annoncées, pour une semaine à venir). */
  sous: boolean;
}

/**
 * Le bilan de chaque ligne sur UNE semaine, jugé par `suiviDesSemaines` (passé figé
 * compris). `presences` : celles de TOUT LE MONDE sur la semaine, par compte — elles
 * disent aussi quelles activités ont eu lieu avant de quitter le programme, pour que
 * le verdict d'une semaine ne dépende pas de la ligne qu'on regarde.
 */
export function bilansDeLaSemaine(p: {
  lignes: readonly LigneSuivi[];
  lundi: string;
  aujourdHui: string;
  programme: ProgrammeSemaine;
  presences: ReadonlyMap<string, readonly Presence[]>;
  /** Les fiches dont cette semaine est excusée. */
  excusees: ReadonlySet<number>;
}): BilanDeLigne[] {
  const programmes = new Map([[p.lundi, p.programme]]);
  const passe = { lundi: p.lundi, aujourdHui: p.aujourdHui, annulees: p.programme.annulees };
  const auProgramme = new Set(p.programme.activites.map((o) => o.key));
  const presencesDeTous = [...p.presences.values()].flat();
  return p.lignes.map((ligne) => {
    const presences = ligne.discordUserId ? (p.presences.get(ligne.discordUserId) ?? []) : [];
    const { cles } = bilanSemaine(p.programme.activites, presences, passe);
    const [c] = suiviDesSemaines({
      lundis: [p.lundi],
      aujourdHui: p.aujourdHui,
      arriveeLe: ligne.fiche?.arriveeLe ?? null,
      excusees: ligne.fiche && p.excusees.has(ligne.fiche.id) ? new Set([p.lundi]) : new Set<string>(),
      programmes,
      presences,
      presencesDeTous,
    }).cases;
    const concernee = estExigee(c.statut);
    return {
      ligne,
      statut: c.statut,
      compte: c.compte,
      cles,
      horsProgramme: [...cles].filter((k) => !auProgramme.has(k)).length,
      concernee,
      sous: concernee && c.compte < PRESENCES_REQUISES,
    };
  });
}

/* ─── Faites et à venir ───────────────────────────────────────────────────── */

/**
 * Les présences d'une semaine qui comptent (`bilanSemaine`, passé figé), réparties
 * entre FAITES et à venir. Faite : sur une activité commencée — ou sur une activité
 * sortie du programme depuis, que le passé figé ne compte que pour un jour passé.
 * Sans le passé figé, mettre un créneau au repos faisait basculer après coup une
 * deuxième chance réussie en échec, et fondre les présences d'un essai.
 */
function faitesEtAVenir(
  lundi: string,
  programme: ProgrammeSemaine,
  presences: readonly Pick<Presence, "occurrenceKey" | "date">[],
  maintenant: InstantIci,
): { faites: number; aVenir: number } {
  const { cles } = bilanSemaine(programme.activites, presences, {
    lundi,
    aujourdHui: maintenant.date,
    annulees: programme.annulees,
  });
  const auProgramme = new Map(programme.activites.map((o) => [o.key, o]));
  let faites = 0;
  for (const cle of cles) {
    const o = auProgramme.get(cle);
    if (!o || commencee(o, maintenant)) faites++;
  }
  return { faites, aVenir: cles.size - faites };
}

/* ─── Deuxièmes chances ───────────────────────────────────────────────────── */

export interface ProgressionChance {
  /** Activités FAITES (commencées, ou faites puis retirées du programme) où la personne était annoncée. */
  faites: number;
  /** Activités encore à venir où elle est annoncée. */
  aVenir: number;
  issue: IssueChance;
  /** Moins d'activités au programme que le minimum, sans les avoir faites : la chance ne pouvait pas réussir. */
  impossible: boolean;
}

/**
 * Où en est une deuxième chance. L'issue se juge sur les activités FAITES : une
 * annonce pour samedi ne vaut pas réussite le mardi — `issueDeuxiemeChance` dit
 * « réussie dès que les 2 activités sont faites ».
 */
export function progressionChance(
  lundi: string,
  programme: ProgrammeSemaine,
  presences: readonly Pick<Presence, "occurrenceKey" | "date">[],
  maintenant: InstantIci,
): ProgressionChance {
  const { faites, aVenir } = faitesEtAVenir(lundi, programme, presences, maintenant);
  return {
    faites,
    aVenir,
    issue: issueDeuxiemeChance(lundi, maintenant.date, faites),
    impossible: faites < PRESENCES_REQUISES && programme.activites.length < PRESENCES_REQUISES,
  };
}

/* ─── Période d'essai ─────────────────────────────────────────────────────── */

/**
 * Les bornes du compte d'un essai : un an en arrière (comme l'historique du
 * tableau), et pas plus loin vers l'avant que les annonces. La borne basse était
 * celle de la navigation des membres (26 semaines) : un essai plus ancien affichait
 * « 2 » pour 18 présences réelles, sur la ligne où l'on décide de le valider.
 */
function bornes(aujourdHui: string): { min: string; max: string } {
  const courant = mondayOf(aujourdHui);
  return {
    min: addDays(courant, -7 * SEMAINES_D_HISTORIQUE),
    max: addDays(courant, 7 * SEMAINES_FUTURES_MAX + 6),
  };
}

/**
 * Les semaines à charger pour compter les présences d'un essai : de l'arrivée à la
 * fin de l'essai, ramenées aux bornes (`bornes`). Vide sans date d'arrivée —
 * l'essai n'a alors pas de début connu, et on ne l'invente pas.
 */
export function semainesDeLEssai(fiche: Pick<FicheSuivi, "arriveeLe" | "essaiJusquAu">, aujourdHui: string): string[] {
  if (!fiche.arriveeLe || !fiche.essaiJusquAu) return [];
  const b = bornes(aujourdHui);
  const debut = fiche.arriveeLe > b.min ? fiche.arriveeLe : b.min;
  const fin = fiche.essaiJusquAu < b.max ? fiche.essaiJusquAu : b.max;
  if (fin < debut) return [];
  const lundis: string[] = [];
  for (let l = mondayOf(debut); l <= fin; l = addDays(l, 7)) lundis.push(l);
  return lundis;
}

export interface EssaiSuivi {
  fiche: FicheSuivi;
  /** En essai aujourd'hui ; sinon l'essai est terminé, et la fiche attend une décision. */
  enCours: boolean;
  /** `null` sans date d'arrivée (on ne sait pas d'où compter), ou si l'essai est hors borne (`horsBorne`). */
  faites: number | null;
  aVenir: number | null;
  /**
   * Le premier jour compté quand l'arrivée est plus ancienne que la borne
   * (`bornes`) : le nombre ne couvre pas tout l'essai, l'écran doit le dire.
   * `null` quand tout l'essai est compté.
   */
  depuis: string | null;
  /**
   * L'essai s'est terminé avant la borne basse (plus d'un an) : rien n'a été chargé,
   * et « 0 » serait faux — l'écran dit « non compté » au lieu d'un chiffre sur lequel
   * on déciderait de valider ou de recaler.
   */
  horsBorne: boolean;
}

/** Ce que rend `presencesPendantEssai` : un compte, ou « hors borne ». */
export type PresencesDeLEssai =
  | { faites: number; aVenir: number; depuis: string | null; horsBorne: false }
  | { faites: null; aVenir: null; depuis: null; horsBorne: true };

/**
 * Les présences d'une personne PENDANT son essai, de son jour d'arrivée (ou de la
 * borne, voir `depuis`) au dernier jour de l'essai inclus. Chaque semaine se compte
 * par `bilanSemaine` avec le passé figé : une présence faite sur un créneau retiré
 * depuis compte encore (`programmes` doit couvrir `semainesDeLEssai`).
 *
 * Un essai fini avant la borne basse n'a aucune semaine chargée (`semainesDeLEssai`) :
 * on rend `horsBorne` plutôt que « 0 » compté depuis une date POSTÉRIEURE à sa fin
 * (arrivée le 02/06/2025, essai jusqu'au 31/08/2025, vu le 30/10/2026).
 */
export function presencesPendantEssai(
  fiche: Pick<FicheSuivi, "arriveeLe" | "essaiJusquAu">,
  presences: readonly Pick<Presence, "occurrenceKey" | "date">[],
  programmes: Programmes,
  maintenant: InstantIci,
): PresencesDeLEssai | null {
  if (!fiche.arriveeLe || !fiche.essaiJusquAu) return null;
  const { min } = bornes(maintenant.date);
  if (fiche.essaiJusquAu < min) return { faites: null, aVenir: null, depuis: null, horsBorne: true };
  const depuis = fiche.arriveeLe < min ? min : null;
  const debut = depuis ?? fiche.arriveeLe;
  const fin = fiche.essaiJusquAu;
  const pendant = presences.filter((p) => p.date >= debut && p.date <= fin);
  let faites = 0;
  let aVenir = 0;
  for (const [lundi, programme] of programmes) {
    if (addDays(lundi, 6) < debut || lundi > fin) continue;
    const r = faitesEtAVenir(lundi, programme, pendant, maintenant);
    faites += r.faites;
    aVenir += r.aVenir;
  }
  return { faites, aVenir, depuis, horsBorne: false };
}

/**
 * Les fiches actives qui ont une fin d'essai : en essai aujourd'hui, ou essai
 * terminé sans décision — le schéma veut qu'on VIDE la date pour valider l'essai,
 * et qu'on pose un départ « recalée » sinon. Les essais en cours d'abord.
 */
export function fichesEnEssai(fiches: readonly FicheSuivi[], aujourdHui: string): { fiche: FicheSuivi; enCours: boolean }[] {
  return fiches
    .filter((f) => f.active && f.essaiJusquAu)
    .map((f) => ({ fiche: f, enCours: enEssai(f.essaiJusquAu, aujourdHui) }))
    .sort((a, b) => Number(b.enCours) - Number(a.enCours) || (a.fiche.essaiJusquAu ?? "").localeCompare(b.fiche.essaiJusquAu ?? ""));
}

/* ─── Départs ─────────────────────────────────────────────────────────────── */

/** Les fiches parties, la plus récente d'abord ; une date inconnue en dernier. */
export function departs(fiches: readonly FicheSuivi[]): { recalees: FicheSuivi[]; quittees: FicheSuivi[] } {
  const parDate = (a: FicheSuivi, b: FicheSuivi) =>
    (b.departLe ?? "").localeCompare(a.departLe ?? "") || a.nom.localeCompare(b.nom, "fr");
  return {
    recalees: fiches.filter((f) => f.depart === "recalee").sort(parDate),
    quittees: fiches.filter((f) => f.depart === "quitte").sort(parDate),
  };
}

/* ─── La période du tableau ───────────────────────────────────────────────── */

/** Huit semaines : la période de deux mois du tableau qui a inspiré celui-ci. */
export const SEMAINES_DU_TABLEAU = 8;

/** La période par défaut : les sept semaines passées et la semaine en cours. */
export function debutParDefaut(aujourdHui: string): string {
  return addDays(mondayOf(aujourdHui), -7 * (SEMAINES_DU_TABLEAU - 1));
}

function dansLesBornes(lundi: string, aujourdHui: string): boolean {
  const courant = mondayOf(aujourdHui);
  return lundi >= addDays(courant, -7 * SEMAINES_D_HISTORIQUE) && lundi <= addDays(courant, 7 * SEMAINES_FUTURES_MAX);
}

/**
 * Le premier lundi du tableau, d'après `?debut=` : ramené à son lundi par
 * `lundiDemande` (AGENTS.md : jamais un simple test de forme), et borné — un an en
 * arrière, et pas plus loin vers l'avant que les annonces. Sinon, la période par défaut.
 */
export function debutDuTableau(v: unknown, aujourdHui: string): string {
  const lundi = lundiDemande(v);
  return lundi && dansLesBornes(lundi, aujourdHui) ? lundi : debutParDefaut(aujourdHui);
}

/** Le début du bloc précédent (`-1`) ou suivant (`1`), ou `null` hors des bornes. */
export function blocVoisin(debut: string, sens: -1 | 1, aujourdHui: string): string | null {
  const voisin = addDays(debut, sens * 7 * SEMAINES_DU_TABLEAU);
  return dansLesBornes(voisin, aujourdHui) ? voisin : null;
}

/** Les `n` lundis à partir de `debut`. */
export function lundisAPartirDe(debut: string, n: number): string[] {
  return Array.from({ length: n }, (_, i) => addDays(debut, 7 * i));
}
