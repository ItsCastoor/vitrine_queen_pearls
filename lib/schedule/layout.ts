import { finEnMinutes, gridBounds, type DaySchedule, type Occurrence } from "./core";

/**
 * Géométrie d'une grille hebdomadaire — calculs purs, partagés par la grille
 * publique et par celle de l'admin.
 *
 * Séparé de `core.ts` : celui-ci répond à « qu'est-ce qui a lieu cette
 * semaine », celui-ci à « où le poser à l'écran ». Séparé des composants :
 * deux grilles s'en servent, et une règle de placement qui vit dans un
 * composant finit recopiée dans l'autre puis désynchronisée.
 */

/** Une ligne de grille par demi-heure : assez fin pour un cours de 21h30. */
export const MINUTES_PAR_LIGNE = 30;

export function minutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}

/**
 * Fin effective d'une occurrence, minuit franchi compris.
 *
 * La règle vit dans `core.ts` : les bornes de la grille s'en servent aussi.
 */
export function finMinutes(o: Occurrence): number {
  return finEnMinutes(o.startTime, o.endTime);
}

/** « 21h » plutôt que « 21h00 », « 22h30 » sinon. */
export function heureCourte(hhmm: string): string {
  const [h, m] = hhmm.split(":");
  return m === "00" ? `${Number(h)}h` : `${Number(h)}h${m}`;
}

/** « 21h – 22h30 », ou « 21h » quand la fin n'est pas connue. */
export function plage(o: Occurrence): string {
  return o.endTime ? `${heureCourte(o.startTime)} – ${heureCourte(o.endTime)}` : heureCourte(o.startTime);
}

export interface Couloirs {
  placees: { o: Occurrence; couloir: number }[];
  nbCouloirs: number;
}

/**
 * Répartit les activités d'une journée en couloirs parallèles.
 *
 * Sans cela, deux activités qui se chevauchent occupent les mêmes cellules de
 * grille et se recouvrent : la seconde masque la première. On place donc chaque
 * activité dans le premier couloir libre à son horaire, exactement comme un
 * agenda. Une journée sans chevauchement garde un seul couloir, donc des cartes
 * pleine largeur.
 *
 * Suppose les occurrences déjà triées par horaire de début — c'est ce que rend
 * `resolveWeek`.
 */
export function repartirEnCouloirs(occurrences: Occurrence[]): Couloirs {
  const finDeCouloir: number[] = [];
  const placees = occurrences.map((o) => {
    const debut = minutes(o.startTime);
    let couloir = finDeCouloir.findIndex((fin) => fin <= debut);
    if (couloir === -1) {
      couloir = finDeCouloir.length;
      finDeCouloir.push(0);
    }
    finDeCouloir[couloir] = finMinutes(o);
    return { o, couloir };
  });
  return { placees, nbCouloirs: Math.max(1, finDeCouloir.length) };
}

export interface Geometrie {
  /** Première et dernière heure affichées. */
  start: number;
  end: number;
  /** Nombre de lignes de grille du corps. */
  lignes: number;
  /** Ligne de grille d'un horaire exprimé en minutes depuis minuit. */
  ligne: (m: number) => number;
  /** Les heures pleines à étiqueter dans la gouttière. */
  heures: number[];
}

/**
 * Bornes et conversion minutes → ligne de grille pour une semaine.
 *
 * Le résultat est borné aux deux extrémités : une activité qui déborde de la
 * plage affichée reste visible, collée au bord, plutôt que de disparaître dans
 * une ligne négative.
 */
export function geometrie(jours: DaySchedule[]): Geometrie {
  const { start, end } = gridBounds(jours);
  const lignes = ((end - start) * 60) / MINUTES_PAR_LIGNE;
  const debutMinutes = start * 60;

  return {
    start,
    end,
    lignes,
    ligne: (m: number) =>
      Math.min(lignes + 1, Math.max(1, Math.floor((m - debutMinutes) / MINUTES_PAR_LIGNE) + 1)),
    heures: Array.from({ length: end - start }, (_, i) => start + i),
  };
}

/**
 * Lignes de début et de fin d'une occurrence.
 *
 * Deux lignes au minimum : une carte d'une demi-heure serait trop basse pour
 * afficher son titre.
 */
export function lignesDe(o: Occurrence, g: Geometrie): { debut: number; fin: number } {
  const debut = g.ligne(minutes(o.startTime));
  const fin = g.ligne(finMinutes(o));
  return { debut, fin: Math.max(fin, debut + 2) };
}
