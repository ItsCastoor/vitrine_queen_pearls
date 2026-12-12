import {
  NIVEAUX,
  estNiveau,
  niveauSuivant,
  normaliserNiveau,
  rangDuNiveau,
  type NiveauId,
} from "@/lib/niveaux";
import type { Figure } from "@/lib/dictionnaire/core";

/**
 * Les examens de niveau — règles PURES (ni base, ni Next, ni horloge) : composer la grille, noter,
 * décider ce qu'un résultat a le droit d'être, et ce que « validé » change. `npm run test:examens`.
 *
 * Le barème est celui du club : chaque ligne de la grille est « Acquis » (1), « En cours » (0,5) ou
 * « Pas maîtrisé » (0). La note est la somme ramenée sur 20, et l'examen est validé dès 10/20.
 *
 * Tout se compte en DEMI-POINTS entiers (acquis = 2, en cours = 1, pas maîtrisé = 0) : « validé dès 10 »
 * est alors `2 × points ≥ maximum`, une comparaison d'entiers, sans la moindre virgule flottante à
 * arrondir du mauvais côté de la barre.
 *
 * Le SERVEUR recalcule toujours : la note affichée par la page pendant la saisie est un confort,
 * jamais une donnée envoyée et crue.
 */

/* ─── Appréciations ───────────────────────────────────────────────────────── */

export const APPRECIATIONS = [
  { id: "acquis", libelle: "Acquis", points: 2, valeur: "1" },
  { id: "en_cours", libelle: "En cours", points: 1, valeur: "0,5" },
  { id: "non_maitrise", libelle: "Pas maîtrisé", points: 0, valeur: "0" },
] as const;

export type AppreciationId = (typeof APPRECIATIONS)[number]["id"];

export function estAppreciation(v: unknown): v is AppreciationId {
  return typeof v === "string" && APPRECIATIONS.some((a) => a.id === v);
}

/** Une valeur lue d'un formulaire : une appréciation connue, ou « non noté » (`null`). */
export function lireAppreciation(v: unknown): AppreciationId | null {
  return estAppreciation(v) ? v : null;
}

export function pointsDe(a: AppreciationId | null): number {
  return APPRECIATIONS.find((x) => x.id === a)?.points ?? 0;
}

/* ─── Résultat ────────────────────────────────────────────────────────────── */

/**
 * Le verdict, posé par l'évaluatrice. Pas de verdict (`null`) : l'examen est en cours.
 * - `valide` : niveau obtenu, le diplôme se délivre, le niveau de la fiche monte ;
 * - `a_retravailler` : refusé pour l'instant, la membre retravaille et repasse ;
 * - `nouvelle_evaluation` : à refaire (séance manquée, conditions) — un geste manuel de l'évaluatrice,
 *   jamais déduit de la note.
 */
export const RESULTATS = [
  { id: "valide", libelle: "Validé" },
  { id: "a_retravailler", libelle: "À retravailler" },
  { id: "nouvelle_evaluation", libelle: "Nouvelle évaluation" },
] as const;

export type ResultatId = (typeof RESULTATS)[number]["id"];

export function estResultat(v: unknown): v is ResultatId {
  return typeof v === "string" && RESULTATS.some((r) => r.id === v);
}

/** Valeur lue d'un formulaire ou de la base : un résultat connu, ou `null` (= en cours). */
export function lireResultat(v: unknown): ResultatId | null {
  return estResultat(v) ? v : null;
}

export function libelleDuResultat(r: ResultatId | null): string {
  return RESULTATS.find((x) => x.id === r)?.libelle ?? "En cours";
}

/* ─── La grille ───────────────────────────────────────────────────────────── */

export interface LigneDeGrille {
  /** `null` pour une ligne dont la figure a été supprimée du Dictionnaire depuis. */
  figureId: number | null;
  label: string;
  kind: "base" | "figure";
}

export interface LigneNotee extends LigneDeGrille {
  rating: AppreciationId | null;
}

function rangDeFigure(f: Figure): number {
  return estNiveau(f.level) ? rangDuNiveau(f.level) : Number.POSITIVE_INFINITY;
}

function parRangEtNom(a: Figure, b: Figure): number {
  return a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, "fr") || a.id - b.id;
}

/**
 * La grille d'un examen de `niveau` : les BASES du niveau et de ceux d'en dessous (les soins, les
 * lignes de la halle, l'installation : tout ce qu'on doit savoir à ce stade), puis les FIGURES de ce
 * niveau-là seulement. Les figures d'un niveau inférieur ont déjà été jugées à son examen.
 *
 * Reçoit des entrées DÉJÀ publiées (c'est la requête qui filtre). Un niveau inconnu en base n'entre
 * dans aucune grille. Photographiée à la création de l'examen (`exam_items`) : modifier le
 * Dictionnaire ensuite ne réécrit pas l'histoire d'un examen passé.
 */
export function composerGrille(figures: readonly Figure[], niveau: NiveauId): LigneDeGrille[] {
  const rang = rangDuNiveau(niveau);
  const pourLeNiveau = (f: Figure) => rangDeFigure(f) <= rang;
  const bases = figures
    .filter((f) => f.kind === "base" && pourLeNiveau(f))
    .sort((a, b) => rangDeFigure(a) - rangDeFigure(b) || parRangEtNom(a, b));
  const duNiveau = figures.filter((f) => f.kind !== "base" && f.level === niveau).sort(parRangEtNom);
  return [
    ...bases.map((f) => ({ figureId: f.id, label: f.name, kind: "base" as const })),
    ...duNiveau.map((f) => ({ figureId: f.id, label: f.name, kind: "figure" as const })),
  ];
}

/**
 * Les lignes que la grille d'un examen devrait avoir et qu'elle n'a pas : ce qui a été ajouté au
 * Dictionnaire depuis sa création. Rien n'est jamais retiré — une ligne déjà notée est de l'histoire.
 */
export function lignesAjoutees(existantes: readonly { figureId: number | null }[], voulues: readonly LigneDeGrille[]): LigneDeGrille[] {
  const deja = new Set(existantes.map((l) => l.figureId).filter((id): id is number => id !== null));
  return voulues.filter((l) => l.figureId !== null && !deja.has(l.figureId));
}

/* ─── La note ─────────────────────────────────────────────────────────────── */

export interface Bilan {
  /** Nombre de lignes de la grille. */
  lignes: number;
  /** Lignes déjà appréciées. */
  notees: number;
  /** Demi-points obtenus (acquis = 2, en cours = 1). */
  points: number;
  /** Demi-points possibles : 2 par ligne. */
  maximum: number;
  /** Toutes les lignes sont appréciées. */
  complet: boolean;
  /** Note sur 20 arrondie au dixième, ou `null` quand la grille est vide. Provisoire tant que `complet` est faux. */
  noteSur20: number | null;
  /** La note atteint 10/20 (comparaison d'entiers, jamais d'après `noteSur20`). */
  atteint10: boolean;
}

/**
 * Arrondi au dixième qui ne franchit jamais une barre : 9,96 ne s'affiche PAS « 10 » (ce serait
 * annoncer une réussite que la comparaison exacte refuse), ni 19,96 « 20 ».
 */
export function arrondirSansFranchir(exacte: number): number {
  const arrondie = Math.round(exacte * 10) / 10;
  if (exacte < 10 && arrondie >= 10) return 9.9;
  if (exacte < 20 && arrondie >= 20) return 19.9;
  return arrondie;
}

/**
 * Le bilan d'après des COMPTEURS (lignes, lignes notées, demi-points) : la liste des examens les lit
 * d'un `GROUP BY` sans charger chaque ligne, et la formule reste UNE seule, la même que celle de la
 * page d'un examen.
 */
export function bilanDepuisCompteurs(lignes: number, notees: number, points: number): Bilan {
  const maximum = lignes * 2;
  return {
    lignes,
    notees,
    points,
    maximum,
    complet: lignes > 0 && notees === lignes,
    noteSur20: maximum === 0 ? null : arrondirSansFranchir((points * 20) / maximum),
    atteint10: maximum > 0 && points * 2 >= maximum,
  };
}

export function bilanDeLaGrille(lignes: readonly { rating: unknown }[]): Bilan {
  const notees = lignes.filter((l) => lireAppreciation(l.rating) !== null).length;
  const points = lignes.reduce((s, l) => s + pointsDe(lireAppreciation(l.rating)), 0);
  return bilanDepuisCompteurs(lignes.length, notees, points);
}

/** « 14,5 » : la virgule française, un seul chiffre après si besoin. */
export function formaterNote(note: number | null): string {
  if (note === null) return "—";
  return String(note).replace(".", ",");
}

/** « 1,5 » : les points tels qu'on les lit (le demi-point s'écrit « ,5 »). */
export function formaterPoints(demiPoints: number): string {
  return formaterNote(demiPoints / 2);
}

/* ─── Note saisie à la main (reprise d'un examen passé sans grille) ───────── */

/**
 * Une note sur 20 saisie à la main : `{ ok: true, dixiemes }` (entier de 0 à 200), ou `ok: false`
 * quand elle est illisible ou hors de 0 à 20. Vide : `{ ok: true, dixiemes: null }`. Virgule ou point,
 * deux décimales au plus.
 *
 * L'arrondi au dixième **ne franchit jamais 10 ni 20** : « 9,96 » s'enregistre 9,9, comme
 * `arrondirSansFranchir` le fait pour une grille. Sans cela « 9,96 » devenait 10,0 et passait pour
 * suffisant — la même erreur que « validé se juge sur la note arrondie ».
 */
export function lireNoteManuelle(v: unknown): { ok: true; dixiemes: number | null } | { ok: false } {
  if (v === null || v === undefined) return { ok: true, dixiemes: null };
  const brut = String(v).trim().replace(",", ".");
  if (brut === "") return { ok: true, dixiemes: null };
  const m = /^(\d{1,2})(?:\.(\d{1,2}))?$/.exec(brut);
  if (!m) return { ok: false };
  // En centièmes entiers : aucune virgule flottante dans la comparaison avec 10 et 20.
  const centiemes = Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0"));
  if (centiemes > 2000) return { ok: false };
  let dixiemes = Math.round(centiemes / 10);
  if (centiemes < 1000) dixiemes = Math.min(dixiemes, 99);
  else if (centiemes < 2000) dixiemes = Math.min(dixiemes, 199);
  return { ok: true, dixiemes };
}

/* ─── Ce qu'un résultat a le droit d'être ─────────────────────────────────── */

export type MotifDeRefus = "incomplet" | "note-insuffisante" | "grille-vide";

export interface ExamenAJuger {
  /** Un examen avec grille (le cas normal) ou la reprise d'un examen passé, sans grille. */
  avecGrille: boolean;
  lignes: readonly { rating: unknown }[];
  /** Reprise sans grille : la note du procès-verbal, en dixièmes (0 à 200), ou `null`. */
  noteManuelleDixiemes: number | null;
}

/**
 * Peut-on poser ce résultat ? Seul « validé » se discute :
 * - avec grille : toutes les lignes appréciées (`incomplet`) ET 10/20 atteint (`note-insuffisante`) ;
 * - sans grille (reprise d'un examen d'avant le site) : l'évaluatrice atteste, la note n'est que
 *   facultative — mais si elle est écrite et sous 10, elle contredit « validé ».
 * « À retravailler » et « nouvelle évaluation » sont des décisions de l'évaluatrice : jamais refusées.
 */
export function verifierResultat(
  resultat: ResultatId | null,
  e: ExamenAJuger,
): { ok: true } | { ok: false; motif: MotifDeRefus } {
  if (resultat !== "valide") return { ok: true };
  if (!e.avecGrille) {
    if (e.noteManuelleDixiemes !== null && e.noteManuelleDixiemes < 100) return { ok: false, motif: "note-insuffisante" };
    return { ok: true };
  }
  const b = bilanDeLaGrille(e.lignes);
  if (b.lignes === 0) return { ok: false, motif: "grille-vide" };
  if (!b.complet) return { ok: false, motif: "incomplet" };
  if (!b.atteint10) return { ok: false, motif: "note-insuffisante" };
  return { ok: true };
}

/* ─── Ce que « validé » change ────────────────────────────────────────────── */

/**
 * Le niveau de la fiche après la validation d'un examen de `examine` : celui d'au-dessus (réussir le
 * débutant ouvre l'intermédiaire), sans jamais BAISSER. Un examen d'un niveau déjà dépassé — la
 * reprise d'un diplôme ancien, un examen refait — ne reclasse personne vers le bas. Au sommet
 * (avancé) il n'y a pas de niveau au-dessus : la fiche reste « avancée ».
 */
export function niveauApresValidation(actuel: unknown, examine: NiveauId): NiveauId {
  const cible = niveauSuivant(examine) ?? examine;
  const courant = normaliserNiveau(actuel);
  if (courant === null) return cible;
  return rangDuNiveau(courant) >= rangDuNiveau(cible) ? courant : cible;
}

/* ─── Affichage ───────────────────────────────────────────────────────────── */

export function libelleDuNiveauExamine(niveau: unknown): string {
  const n = NIVEAUX.find((x) => x.id === niveau);
  return n ? n.libelle : "Niveau inconnu";
}

/** Le niveau proposé par défaut pour un nouvel examen : celui qui reste à passer. */
export function niveauAPasser(niveauDeLaFiche: unknown): NiveauId {
  // Une fiche sans niveau est débutante : le premier examen est celui du débutant.
  return normaliserNiveau(niveauDeLaFiche) ?? "debutant";
}
