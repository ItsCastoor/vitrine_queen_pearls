import { estNiveau, type NiveauId } from "@/lib/niveaux";

/**
 * Les grilles d'évaluation du club : celles des documents « Grille d'évaluation Dressage » (Queen Pearls,
 * club équestre), reprises MOT POUR MOT. Module PUR.
 *
 * **Une grille par NIVEAU.** Celle des Débutants est la première que le club a fournie ; les grilles
 * Intermédiaire et Avancé seront ajoutées quand il enverra leurs documents. D'ici là `grillePourNiveau`
 * rend `null` pour ces niveaux : on ne peut pas ouvrir d'examen AVEC grille à ce niveau (refus
 * `grille-absente`, dit à l'écran), seulement un examen déjà passé avant le site, saisi sans grille.
 * **Ne jamais prêter la grille d'un niveau à un autre** : les examens auraient l'air complets sans l'être.
 *
 * Elles ne dépendent PAS du Dictionnaire — on peut faire passer un examen sans qu'une seule figure y soit
 * saisie. Le Dictionnaire est une page de référence pour les membres ; la grille d'examen est le document.
 *
 * Chaque ligne a un NUMÉRO (1, 2, 3…) : l'ordre de lecture du document, bases d'abord, puis les figures
 * colonne de gauche, puis colonne de droite (le numéro est la POSITION dans la liste du niveau). C'est ce
 * numéro qui désigne la ligne dans le formulaire (`note-<numero>`) et qui est rangé dans
 * `exam_items.sort_order`. La grille est PHOTOGRAPHIÉE dans `exam_items` à la création d'un examen, et la
 * page d'un examen se dessine d'après SES lignes, pas d'après ces listes : les changer (une figure
 * ajoutée, un libellé corrigé, même au milieu) ne touche que les examens créés ensuite.
 *
 * **Pour ajouter un niveau** : une entrée de plus dans `GRILLES`, avec `fabriquerGrille({ bases, figures })`
 * (les figures sont coupées en deux colonnes de même hauteur par `enDeuxColonnes`, première colonne la
 * plus longue si le nombre est impair). Rien d'autre à changer : page, formulaire, action et tests le lisent.
 */

export interface LigneDuModele {
  /** 1, 2, 3… dans l'ordre du document. */
  numero: number;
  label: string;
  kind: "base" | "figure";
}

interface DefinitionDeGrille {
  /** « Bases » du document : le premier tableau. */
  bases: readonly string[];
  /** « Figures » du document : la colonne de gauche, puis celle de droite, à la suite. */
  figures: readonly string[];
}

function fabriquerGrille(d: DefinitionDeGrille): readonly LigneDuModele[] {
  return [
    ...d.bases.map((label) => ({ label, kind: "base" as const })),
    ...d.figures.map((label) => ({ label, kind: "figure" as const })),
  ].map((l, i) => ({ numero: i + 1, ...l }));
}

/** Le document des Débutants : 3 bases, puis 20 figures (dix à gauche, dix à droite). */
const GRILLE_DEBUTANT = fabriquerGrille({
  bases: ["Soins chevaux + mise des points", "Lignes de la Halles", "Installation en “E”"],
  figures: [
    "Diagonale",
    "Volte",
    "Volte Arrière",
    "Volte en I, Abeille, Orbite",
    "Jet avant + Arrière",
    "Volte en Jet",
    "Infini",
    "Destiné",
    "Bobine",
    "Strike",
    "Pic",
    "Clef",
    "S",
    "Boucle",
    "Retraite",
    "Brume",
    "Poil",
    "Doubler",
    "Volte Doubler",
    "Volte en clef",
  ],
});

/** Les grilles connues, par niveau. Un niveau absent d'ici n'a pas encore sa grille. */
export const GRILLES: Readonly<Partial<Record<NiveauId, readonly LigneDuModele[]>>> = {
  debutant: GRILLE_DEBUTANT,
};

/** La grille d'un niveau, ou `null` : niveau inconnu, ou grille pas encore fournie par le club. */
export function grillePourNiveau(niveau: unknown): readonly LigneDuModele[] | null {
  return estNiveau(niveau) ? (GRILLES[niveau] ?? null) : null;
}

/**
 * Coupe une liste en deux colonnes qui se lisent à la suite (la première reçoit la ligne de trop si le
 * nombre est impair) : les figures du document sont rangées ainsi, dix et dix.
 */
export function enDeuxColonnes<T>(lignes: readonly T[]): [T[], T[]] {
  const moitie = Math.ceil(lignes.length / 2);
  return [lignes.slice(0, moitie), lignes.slice(moitie)];
}
