import { NIVEAUX, estNiveau, niveauxVisibles, type Lecteur, type NiveauId } from "@/lib/niveaux";

/**
 * Le Dictionnaire — règles PURES (`npm run test:niveaux`) : qui voit quoi, comment on range, ce
 * qu'on accepte à l'enregistrement. La lecture en base est dans `queries.ts`.
 */

export const GENRES = [
  { id: "figure", libelle: "Figure" },
  { id: "base", libelle: "Base" },
] as const;

export type GenreId = (typeof GENRES)[number]["id"];

export function estGenre(v: unknown): v is GenreId {
  return typeof v === "string" && GENRES.some((g) => g.id === v);
}

/** Les longueurs des colonnes `figures.name` (191) et `figures.video_url` (512). */
export const LONGUEUR_NOM_MAX = 191;
export const LONGUEUR_LIEN_MAX = 512;

export interface Figure {
  id: number;
  name: string;
  kind: string;
  level: string;
  description: string | null;
  imageUrl: string | null;
  videoUrl: string | null;
  sortOrder: number;
}

/**
 * Une adresse affichable : `http` ou `https`, rien d'autre. Un lien saisi à la main finit en
 * `href` sur le site : sans ce filtre, `javascript:…` y serait cliquable.
 */
export function lienSur(v: string | null | undefined): string | null {
  if (!v || !v.trim()) return null;
  try {
    const u = new URL(v.trim());
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
  } catch {
    return null;
  }
}

/**
 * Ce qu'on accepte d'une entrée à l'enregistrement. REFUSE (en le disant) plutôt que de corriger en
 * silence : un niveau inconnu rangerait la figure nulle part, un lien rejeté sans un mot ferait
 * croire la vidéo enregistrée.
 */
export function appliquerFigure(values: Record<string, unknown>): void {
  if (!estNiveau(values.level)) {
    throw new Error("Niveau obligatoire : choisissez Débutant, Intermédiaire ou Avancé. Rien n'a été enregistré.");
  }
  // Le serveur MySQL n'est pas en mode strict : un texte trop long serait COUPÉ en silence, et une
  // adresse coupée désigne une autre page. Refus net, avec la limite.
  if (typeof values.name === "string" && values.name.length > LONGUEUR_NOM_MAX) {
    throw new Error(`Nom trop long (${LONGUEUR_NOM_MAX} caractères au plus). Rien n'a été enregistré.`);
  }
  if (values.kind == null || values.kind === "") values.kind = "figure";
  if (!estGenre(values.kind)) {
    throw new Error("Type inconnu : choisissez Figure ou Base. Rien n'a été enregistré.");
  }
  const lien = values.videoUrl;
  if (typeof lien === "string" && lien.trim() !== "") {
    const sur = lienSur(lien);
    if (!sur) {
      throw new Error("Le lien de la vidéo doit être une adresse complète, commençant par https:// (ou http://). Rien n'a été enregistré.");
    }
    if (sur.length > LONGUEUR_LIEN_MAX) {
      throw new Error(`Le lien de la vidéo est trop long (${LONGUEUR_LIEN_MAX} caractères au plus). Rien n'a été enregistré.`);
    }
    values.videoUrl = sur;
  } else {
    values.videoUrl = null;
  }
}

export interface GroupeDeNiveau {
  niveau: NiveauId;
  libelle: string;
  bases: Figure[];
  figures: Figure[];
}

function parRang(a: Figure, b: Figure): number {
  return a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, "fr") || a.id - b.id;
}

/**
 * Les entrées qu'un lecteur voit, par niveau, du plus bas au plus haut, les bases avant les
 * figures. Filtre AUSSI ici, même si la requête l'a déjà fait : la règle ne doit pas dépendre
 * d'un seul endroit. Un niveau sans entrée apparaît quand même, vide : c'est à l'écran de dire
 * « rien pour l'instant ».
 */
export function groupesPourLecteur(figures: readonly Figure[], lecteur: Lecteur): GroupeDeNiveau[] {
  const visibles = new Set<string>(niveauxVisibles(lecteur));
  return NIVEAUX.filter((n) => visibles.has(n.id)).map((n) => {
    const duNiveau = figures.filter((f) => f.level === n.id).sort(parRang);
    return {
      niveau: n.id,
      libelle: n.libelle,
      bases: duNiveau.filter((f) => f.kind === "base"),
      figures: duNiveau.filter((f) => f.kind !== "base"),
    };
  });
}
