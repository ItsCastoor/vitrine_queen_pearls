/**
 * Catégories d'activité — données publiques.
 *
 * Elles servent à colorer les cartes du calendrier. Le nombre est
 * volontairement restreint : au-delà d'une poignée de teintes, la couleur
 * cesse d'être un repère et devient du bruit.
 */

export const CATEGORY_IDS = [
  "dressage",
  "saut",
  "balade",
  "libre",
  "tournage",
  "evenement",
  "repos",
  "autre",
] as const;

export type CategoryId = (typeof CATEGORY_IDS)[number];

export interface Category {
  id: CategoryId;
  label: string;
  /** Classes Tailwind de la carte. Écrites en toutes lettres : Tailwind ne
   *  détecte pas les noms de classes construits par concaténation. */
  card: string;
  /** Pastille de légende. */
  dot: string;
}

export const CATEGORIES: Record<CategoryId, Category> = {
  dressage: {
    id: "dressage",
    label: "Dressage",
    card: "border-gold/60 bg-gold/15 hover:border-gold",
    dot: "bg-gold",
  },
  saut: {
    id: "saut",
    label: "Saut & Cross",
    card: "border-gold-bright/50 bg-gold-bright/10 hover:border-gold-bright",
    dot: "bg-gold-bright",
  },
  balade: {
    id: "balade",
    label: "Balade",
    card: "border-mist/50 bg-mist/10 hover:border-mist",
    dot: "bg-mist",
  },
  libre: {
    id: "libre",
    label: "Activité libre",
    card: "border-haze/70 bg-haze/25 hover:border-haze",
    dot: "bg-haze",
  },
  tournage: {
    id: "tournage",
    label: "Tournage & Photo",
    card: "border-gold-light/50 bg-gold-light/10 hover:border-gold-light",
    dot: "bg-gold-light",
  },
  evenement: {
    id: "evenement",
    label: "Événement",
    card: "border-gold bg-gold/25 hover:border-gold-bright",
    dot: "bg-gold",
  },
  repos: {
    id: "repos",
    label: "Repos",
    card: "border-mist/30 bg-night-deep/50 hover:border-mist/60",
    dot: "bg-mist/50",
  },
  autre: {
    id: "autre",
    label: "Autre",
    card: "border-gold/40 bg-night-deep/50 hover:border-gold/70",
    dot: "bg-gold/60",
  },
};

export const CATEGORY_LIST: Category[] = CATEGORY_IDS.map((id) => CATEGORIES[id]);

export function isCategoryId(value: string): value is CategoryId {
  return (CATEGORY_IDS as readonly string[]).includes(value);
}

/** Retombe sur « autre » plutôt que de planter sur une valeur inconnue en base. */
export function category(value: string | null | undefined): Category {
  return value && isCategoryId(value) ? CATEGORIES[value] : CATEGORIES.autre;
}

export const DAY_LABELS = [
  "Lundi",
  "Mardi",
  "Mercredi",
  "Jeudi",
  "Vendredi",
  "Samedi",
  "Dimanche",
] as const;

export const DAY_SHORT = ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"] as const;
