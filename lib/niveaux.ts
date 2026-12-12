/**
 * Les trois niveaux d'aptitude du club — module PUR (ni base, ni Next, ni `server-only`) :
 * le site, l'admin, le bot et les scripts lisent la même liste, `npm run test:niveaux`
 * la vérifie.
 *
 * Un niveau est un RANG : qui est « avancé » a passé les deux examens d'avant et voit donc
 * aussi ce qui s'adresse aux niveaux en dessous. L'inverse n'est jamais vrai.
 *
 * Ce que chacun voit (`niveauxVisibles`) :
 * - un membre voit son niveau et ceux en dessous ;
 * - une fiche sans niveau compte comme « débutant » : le plus petit droit, jamais le plus
 *   grand (un champ oublié ne doit rien ouvrir) ;
 * - le STAFF voit tout, quel que soit le niveau de sa fiche : les instructrices enseignent
 *   à tous les niveaux. Le niveau d'une fiche de staff ne sert qu'à l'examen et au rôle Discord.
 */

export const NIVEAUX = [
  { id: "debutant", libelle: "Débutant", rang: 1 },
  { id: "intermediaire", libelle: "Intermédiaire", rang: 2 },
  { id: "avance", libelle: "Avancé", rang: 3 },
] as const;

export type NiveauId = (typeof NIVEAUX)[number]["id"];

export const IDS_NIVEAUX: readonly NiveauId[] = NIVEAUX.map((n) => n.id);

export function estNiveau(v: unknown): v is NiveauId {
  return typeof v === "string" && IDS_NIVEAUX.includes(v as NiveauId);
}

/** Ce qu'on enregistre : un niveau connu, ou rien. Une valeur inconnue (formulaire trafiqué) vaut « rien ». */
export function normaliserNiveau(v: unknown): NiveauId | null {
  return estNiveau(v) ? v : null;
}

export function libelleDuNiveau(id: NiveauId): string {
  return NIVEAUX.find((n) => n.id === id)!.libelle;
}

export function rangDuNiveau(id: NiveauId): number {
  return NIVEAUX.find((n) => n.id === id)!.rang;
}

/** Le niveau d'AU-DESSUS, ou `null` au sommet. C'est celui qu'ouvre un examen réussi. */
export function niveauSuivant(id: NiveauId): NiveauId | null {
  const rang = rangDuNiveau(id);
  return NIVEAUX.find((n) => n.rang === rang + 1)?.id ?? null;
}

export interface Lecteur {
  /** Valeur brute de la fiche : n'importe quoi, `niveauxVisibles` la normalise. */
  niveau: unknown;
  estStaff: boolean;
}

/** Les niveaux dont ce lecteur voit les figures, du plus bas au plus haut. */
export function niveauxVisibles(l: Lecteur): NiveauId[] {
  if (l.estStaff) return [...IDS_NIVEAUX];
  const rang = rangDuNiveau(normaliserNiveau(l.niveau) ?? "debutant");
  return NIVEAUX.filter((n) => n.rang <= rang).map((n) => n.id);
}

export function peutVoir(l: Lecteur, contenu: NiveauId): boolean {
  return niveauxVisibles(l).includes(contenu);
}

/**
 * Le niveau d'une fiche qui ENTRE dans le club (création active, ou activation) : sans
 * choix, une nouvelle membre est débutante. Une fiche de staff n'en reçoit pas : elle voit
 * tout, et un niveau posé d'office se lirait comme un classement que personne n'a fait.
 */
export function niveauALEntree(saisi: unknown, estStaff: boolean): NiveauId | null {
  const n = normaliserNiveau(saisi);
  if (n) return n;
  return estStaff ? null : "debutant";
}
