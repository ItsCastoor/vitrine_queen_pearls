import { MOIS, addDays, estDateISO, libelleCourt, libelleSemaine, mondayOf, type InstantIci } from "@/lib/dates";
import {
  PRESENCES_REQUISES,
  bilanSemaine,
  commencee,
  type Presence,
  type ProgrammeSemaine,
} from "@/lib/presences/core";
import { estExigee, motDuStatut, type CaseSemaine, type StatutSemaine } from "@/lib/presences/suivi";
import type { Occurrence } from "@/lib/schedule/core";

/**
 * Les graphiques de l'espace membre — sans DOM ni base (`npm run test:espace`).
 *
 * Même règle que le compteur de la semaine et que l'admin (`bilanSemaine`, passé
 * figé) : comptent les présences sur des activités au programme, et celles d'un jour
 * passé dont l'activité a disparu depuis sans être annulée. Une séance annulée ne
 * compte plus, ni ici, ni chez l'encadrement.
 *
 * Les semaines sont JUGÉES par `suiviDesSemaines`, le juge de l'admin : avant
 * l'arrivée, semaine d'arrivée, semaine excusée, moins de 2 activités au programme —
 * ni rouge, ni « en dessous du minimum ». Le graphique les jugeait lui-même (compte
 * ≥ 2), et une recrue arrivée la veille voyait onze semaines d'échec que l'admin
 * laissait vides.
 */

/* ─── Mois ──────────────────────────────────────────────────────────────── */

export interface Mois {
  /** « 2026-10 » */
  cle: string;
  /** « octobre 2026 » */
  libelle: string;
  annee: number;
  /** Tous ses jours, du 1er au dernier. */
  jours: string[];
}

/**
 * Un mois désigné par « AAAA-MM », ou `null`. Sert aussi à lire un paramètre
 * d'URL : une forme juste qui ne désigne aucun mois (« 2026-13 ») est refusée, et
 * les années sont bornées pour que les mois voisins existent encore.
 */
export function moisDe(cle: unknown): Mois | null {
  if (typeof cle !== "string" || !/^\d{4}-\d{2}$/.test(cle)) return null;
  const annee = Number(cle.slice(0, 4));
  const m = Number(cle.slice(5, 7));
  if (annee < 2000 || annee > 2100 || m < 1 || m > 12) return null;
  const premier = `${cle}-01`;
  if (!estDateISO(premier)) return null;
  const jours: string[] = [];
  for (let d = premier; d.startsWith(cle); d = addDays(d, 1)) jours.push(d);
  return { cle, libelle: `${MOIS[m - 1]} ${annee}`, annee, jours };
}

/** Le mois d'une date « AAAA-MM-JJ ». */
export function moisDuJour(iso: string): string {
  return iso.slice(0, 7);
}

/** Le mois décalé de `n` (négatif : en arrière). Rend `null` hors des bornes de `moisDe`. */
export function moisDecale(cle: string, n: number): string | null {
  const annee = Number(cle.slice(0, 4));
  const m = Number(cle.slice(5, 7)) - 1 + n;
  const a = annee + Math.floor(m / 12);
  const mm = ((m % 12) + 12) % 12;
  const resultat = `${String(a).padStart(4, "0")}-${String(mm + 1).padStart(2, "0")}`;
  return moisDe(resultat) ? resultat : null;
}

/* ─── Par semaine ───────────────────────────────────────────────────────── */

/**
 * Ce que dit une barre, en couleur ET en signe, comme le tableau de l'admin :
 * - `atteint` : semaine exigée, minimum atteint (✓) — la semaine en cours compte
 *   aussi ses présences à venir, comme le compteur ;
 * - `manque` : semaine JUGÉE (terminée, exigée) sous le minimum (✗) ;
 * - `a-completer` : en cours (ou à venir), pas encore au minimum — rien n'est jugé ;
 * - `non-exigee` : neutre, avec le mot de son statut (`motDuStatut`), même à 2 ou plus.
 */
export type EtatBarre = "atteint" | "manque" | "a-completer" | "non-exigee";

export interface BarreSemaine {
  lundi: string;
  /** « 2 nov. » : le lundi, sous la barre. */
  court: string;
  /** « du 2 au 8 novembre 2026 » : la semaine entière, pour le tableau et la bulle. */
  libelle: string;
  compte: number;
  /** Le statut que lui donne `suiviDesSemaines` : le même que dans le tableau de l'admin. */
  statut: StatutSemaine;
  etat: EtatBarre;
  /** Pour une semaine non exigée, la phrase de son statut (« Semaine excusée… ») ; `null` sinon. */
  mot: string | null;
  /** Le mot court sous la date : « en cours », « arrivée », « excusée »… ; `null` pour une semaine jugée. */
  repere: string | null;
  /** La semaine en cours : son compte peut encore bouger, présences à venir comprises. */
  enCours: boolean;
}

/** Le mot court d'une semaine non exigée, sous sa date : la bulle et le tableau masqué disent la phrase entière. */
const REPERES: Partial<Record<StatutSemaine, string>> = {
  avant: "avant",
  arrivee: "arrivée",
  excusee: "excusée",
  "sans-activite": "non exigée",
};

function etatDeLaBarre(statut: StatutSemaine, compte: number): EtatBarre {
  if (!estExigee(statut)) return "non-exigee";
  if (compte >= PRESENCES_REQUISES) return "atteint";
  return statut === "jugee" ? "manque" : "a-completer";
}

/**
 * Une barre par semaine, dans l'ordre des cases de `suiviDesSemaines` : son compte
 * (passé figé) et son statut, sans rien rejuger.
 */
export function barresParSemaine(cases: readonly CaseSemaine[], aujourdHui: string): BarreSemaine[] {
  const courant = mondayOf(aujourdHui);
  return cases.map((c) => {
    const etat = etatDeLaBarre(c.statut, c.compte);
    const enCours = c.lundi === courant;
    return {
      lundi: c.lundi,
      court: libelleCourt(c.lundi),
      libelle: libelleSemaine(c.lundi),
      compte: c.compte,
      statut: c.statut,
      etat,
      mot: etat === "non-exigee" ? motDuStatut(c.statut) : null,
      repere: etat === "non-exigee" ? (REPERES[c.statut] ?? "non exigée") : enCours ? "en cours" : null,
      enCours,
    };
  });
}

/**
 * Le bilan des barres : sur combien de semaines EXIGÉES (jugées ou en cours, comme
 * l'« attendu » de l'admin) le minimum est atteint. Les semaines non exigées n'entrent
 * pas dans le total : « atteint 0 semaine sur 12 » pour une recrue arrivée la veille
 * aurait compté onze semaines où rien ne lui était demandé.
 */
export function bilanDesBarres(barres: readonly Pick<BarreSemaine, "statut" | "etat">[]): {
  atteintes: number;
  exigees: number;
  nonExigees: number;
} {
  const exigees = barres.filter((b) => b.statut === "jugee" || b.statut === "en-cours");
  return {
    atteintes: exigees.filter((b) => b.etat === "atteint").length,
    exigees: exigees.length,
    nonExigees: barres.filter((b) => b.etat === "non-exigee").length,
  };
}

/**
 * Le haut de l'échelle des barres. Toujours AU-DESSUS du minimum : la ligne du
 * minimum doit se voir même quand aucune semaine ne l'atteint, et une barre qui
 * l'atteint tout juste ne doit pas se confondre avec le haut du graphique.
 */
export function hautDeLEchelle(barres: readonly Pick<BarreSemaine, "compte">[]): number {
  return Math.max(PRESENCES_REQUISES + 1, ...barres.map((b) => b.compte));
}

/* ─── Calendrier ────────────────────────────────────────────────────────── */

export interface CaseCalendrier {
  date: string;
  /** Faux pour les jours du mois voisin qui complètent la première et la dernière semaine. */
  dansLeMois: boolean;
  estAujourdHui: boolean;
  /** Les activités de ce jour où la personne est annoncée, encore au programme, dans l'ordre de l'heure. */
  activites: Occurrence[];
  /**
   * Combien d'entre elles n'ont pas encore commencé (« elle viendra », et non « elle
   * était là »). Le même jour et dans l'ordre de l'heure, ce sont les DERNIÈRES de la liste.
   */
  aVenir: number;
  /**
   * Présences d'un jour passé dont l'activité a quitté le programme depuis : elles
   * comptent (passé figé), et sont donc faites ; sans titre à montrer.
   */
  retirees: number;
}

/**
 * La forme d'une case : `faite` (case pleine, ✓), `a-venir` (pointillé), ou `mixte` —
 * aujourd'hui, une activité faite et une autre à venir. Le calendrier ne regardait
 * que « tout est passé ? » : un jour mixte s'affichait entièrement « à venir », sans
 * rien dire de la séance de 14 h où elle était.
 */
export function formeDuJour(c: Pick<CaseCalendrier, "activites" | "aVenir" | "retirees">): {
  forme: "vide" | "faite" | "a-venir" | "mixte";
  faites: number;
  aVenir: number;
} {
  const n = c.activites.length + c.retirees;
  const faites = n - c.aVenir;
  const forme = n === 0 ? "vide" : c.aVenir === 0 ? "faite" : faites === 0 ? "a-venir" : "mixte";
  return { forme, faites, aVenir: c.aVenir };
}

/**
 * La phrase sous le calendrier : combien de présences dans le mois, et combien à venir.
 * Au singulier, « toutes à venir » ne se dit pas : « 1 présence en novembre 2026, toutes
 * à venir. » (constaté en revue).
 */
export function resumeDuMois(total: number, aVenir: number, libelleMois: string): string {
  if (total === 0) return `Aucune présence en ${libelleMois}.`;
  const base = `${total} présence${total > 1 ? "s" : ""} en ${libelleMois}`;
  if (aVenir === 0) return `${base}.`;
  if (aVenir === total) return `${base}, ${total === 1 ? "à venir" : "toutes à venir"}.`;
  return `${base}, dont ${aVenir} à venir.`;
}

/** Le lundi de chaque ligne du calendrier : les semaines dont il faut lire le programme. */
export function lundisDuCalendrier(mois: Mois): string[] {
  const premier = mondayOf(mois.jours[0]);
  const dernier = mondayOf(mois.jours[mois.jours.length - 1]);
  const lundis: string[] = [];
  for (let l = premier; l <= dernier; l = addDays(l, 7)) lundis.push(l);
  return lundis;
}

/**
 * Le mois en semaines du lundi au dimanche, chaque jour avec les activités où la
 * personne s'est annoncée. Les jours des mois voisins complètent les semaines mais
 * ne portent rien : le mois affiché est le seul dont on parle.
 *
 * `programmes` : le programme de chaque semaine du calendrier (`lundisDuCalendrier`),
 * par lundi. Ce qui compte est ce que compte `bilanSemaine` avec le passé figé — la
 * même règle que les barres et le compteur, une semaine après l'autre.
 */
export function calendrier(
  mois: Mois,
  programmes: ReadonlyMap<string, ProgrammeSemaine>,
  presences: readonly Pick<Presence, "occurrenceKey" | "date">[],
  maintenant: InstantIci,
): CaseCalendrier[][] {
  const parJour = new Map<string, { activites: Occurrence[]; retirees: number }>();
  const du = (date: string) => {
    let j = parJour.get(date);
    if (!j) parJour.set(date, (j = { activites: [], retirees: 0 }));
    return j;
  };
  const lundis = lundisDuCalendrier(mois);
  for (const lundi of lundis) {
    const programme = programmes.get(lundi) ?? { activites: [], annulees: new Set<string>() };
    const { cles } = bilanSemaine(programme.activites, presences, {
      lundi,
      aujourdHui: maintenant.date,
      annulees: programme.annulees,
    });
    const auProgramme = new Set(programme.activites.map((o) => o.key));
    for (const o of programme.activites) if (cles.has(o.key)) du(o.date).activites.push(o);
    for (const p of presences) if (cles.has(p.occurrenceKey) && !auProgramme.has(p.occurrenceKey)) du(p.date).retirees++;
  }

  return lundis.map((lundi) =>
    Array.from({ length: 7 }, (_, i): CaseCalendrier => {
      const date = addDays(lundi, i);
      const dansLeMois = date.startsWith(mois.cle);
      const jour = dansLeMois ? parJour.get(date) : undefined;
      const activites = [...(jour?.activites ?? [])].sort(
        (a, b) => a.startTime.localeCompare(b.startTime) || a.key.localeCompare(b.key),
      );
      return {
        date,
        dansLeMois,
        estAujourdHui: date === maintenant.date,
        activites,
        aVenir: activites.filter((o) => !commencee(o, maintenant)).length,
        retirees: jour?.retirees ?? 0,
      };
    }),
  );
}
