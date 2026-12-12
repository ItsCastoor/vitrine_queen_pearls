import type { NiveauId } from "@/lib/niveaux";
import { LARGEURS_MILLIEMES, LARGEUR_PAR_DEFAUT } from "./largeurs-cormorant";

/**
 * La mise en page des diplômes — PURE (aucune lecture de fichier, aucun rendu) : les cadres où
 * s'écrivent la date et le nom, mesurés sur les trois images fournies par le club, et les règles
 * pour faire tenir un texte dans son cadre. Testé par `npm run test:examens`.
 *
 * Les images (`assets/diplomes/<niveau>.png`) sont celles du club, dont les POINTILLÉS ont été
 * effacés par `npm run diplomes:preparer` : la date et le nom s'écrivent à leur place. Le reste
 * du texte (titre, « établie le … par la dirigeante des Queen Pearls, Katarina PearlRiver »,
 * « conférant aussi son évolution… ») est dans l'image : le changer, c'est changer l'image.
 *
 * Les coordonnées sont en pixels de l'image d'origine. Les cadres couvrent les pointillés effacés ;
 * `base` est la ligne de base du texte voisin (la dernière ligne de points). Le cadre du nom s'arrête
 * avant la VIRGULE qui suit le pointillé (« conféré à ………, conférant ») : elle fait partie de l'image
 * et ne doit être ni effacée ni recouverte.
 */

export interface Cadre {
  x: number;
  /** Largeur disponible entre le mot qui précède et celui qui suit. */
  largeur: number;
  /** Ligne de base du texte voisin, en pixels depuis le haut. */
  base: number;
}

export interface ModeleDiplome {
  niveau: NiveauId;
  /** Dimensions de l'image fournie. */
  largeur: number;
  hauteur: number;
  date: Cadre;
  nom: Cadre;
  /** Les pointillés à effacer, rectangles en pixels (bornes incluses). */
  pointilles: { x0: number; y0: number; x1: number; y1: number }[];
}

export const MODELES_DIPLOME: Readonly<Record<NiveauId, ModeleDiplome>> = {
  debutant: {
    niveau: "debutant",
    largeur: 972,
    hauteur: 691,
    date: { x: 429, largeur: 213, base: 307 },
    nom: { x: 445, largeur: 213, base: 439 },
    pointilles: [
      { x0: 429, y0: 304, x1: 641, y1: 307 },
      { x0: 445, y0: 436, x1: 655, y1: 439 },
    ],
  },
  intermediaire: {
    niveau: "intermediaire",
    largeur: 975,
    hauteur: 688,
    date: { x: 483, largeur: 169, base: 366 },
    nom: { x: 431, largeur: 233, base: 497 },
    pointilles: [
      { x0: 483, y0: 363, x1: 651, y1: 366 },
      { x0: 431, y0: 494, x1: 661, y1: 497 },
    ],
  },
  avance: {
    niveau: "avance",
    largeur: 972,
    hauteur: 691,
    date: { x: 398, largeur: 170, base: 366 },
    nom: { x: 434, largeur: 233, base: 497 },
    pointilles: [
      { x0: 398, y0: 363, x1: 567, y1: 366 },
      { x0: 434, y0: 494, x1: 664, y1: 497 },
    ],
  },
};

/**
 * Taille de départ du texte écrit. Le corps du diplôme est dans une autre police, à la hauteur
 * d'x plus grande : à 34 px, Cormorant Garamond a la même présence que lui (constaté sur les rendus).
 */
export const TAILLE_TEXTE = 34;
/** Au-dessous, un nom devient illisible : on le tronque plutôt que de le rendre minuscule. */
export const TAILLE_MIN = 20;
/** Part de la largeur du cadre qu'on occupe : le crénage, que la table ne connaît pas, et un peu d'air. */
const REMPLISSAGE = 0.96;

/**
 * Cormorant Garamond : ascendante 0,924 em, descendante 0,287 em (tables `hhea` du fichier fourni).
 * Dans une ligne de hauteur 1 em, la ligne de base tombe à (1 − 1,211) / 2 + 0,924 = 0,8185 em du haut.
 */
export const RATIO_LIGNE_DE_BASE = 0.8185;

/** Le haut de la boîte de texte (hauteur de ligne = taille) pour que sa ligne de base tombe sur `base`. */
export function hautDuTexte(base: number, taille: number): number {
  return Math.round(base - RATIO_LIGNE_DE_BASE * taille);
}

const MOIS = [
  "janvier", "février", "mars", "avril", "mai", "juin",
  "juillet", "août", "septembre", "octobre", "novembre", "décembre",
];

/**
 * La date d'examen telle qu'elle s'écrit dans la phrase : `JJ/MM/AAAA`. Le cadre de la date est
 * étroit (170 à 213 px) : « 28 septembre 2026 » n'y tiendrait pas à la taille du texte voisin.
 */
export function dateDuDiplome(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return "";
  return `${m[3]}/${m[2]}/${m[1]}`;
}

/** La même date en toutes lettres, pour le message Discord : « 7 juillet 2026 ». */
export function dateEnToutesLettres(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return "";
  const mois = MOIS[Number(m[2]) - 1];
  if (!mois) return "";
  const jour = Number(m[3]);
  return `${jour === 1 ? "1er" : jour} ${mois} ${m[1]}`;
}

/** Ce que la police du diplôme sait dessiner : lettres latines, chiffres, espace, apostrophe, tiret, point. */
const IMPRIMABLE = /[\p{Script=Latin}\p{N} '’.\-]/u;

function dessinable(c: string): boolean {
  return IMPRIMABLE.test(c) && LARGEURS_MILLIEMES[c.codePointAt(0)!] !== undefined;
}

/** Les lettres barrées que NFD ne décompose pas : leur lettre de base, à la main. */
const LETTRES_BARREES: Readonly<Record<string, string>> = {
  "Ł": "L", "ł": "l", "Đ": "D", "đ": "d", "Ħ": "H", "ħ": "h", "Ŧ": "T", "ŧ": "t",
};

/** « ğ » → « g », « Ş » → « S », « Ł » → « L » : la lettre de base, quand la police n'a pas la lettre. */
function sansAccent(c: string): string | null {
  const barree = LETTRES_BARREES[c];
  if (barree) return barree;
  const base = c.normalize("NFD").replace(/\p{M}/gu, "");
  return base !== c && base !== "" && Array.from(base).every(dessinable) ? base : null;
}

function nomNormalise(brut: string | null | undefined): string {
  return (brut ?? "").normalize("NFKC").replace(/\s+/g, " ").trim();
}

/**
 * Le nom tel qu'on peut l'imprimer avec la police fournie. Chaque caractère est jugé sur les glyphes
 * que la police CONTIENT (la table de largeurs en est la liste), pas sur un alphabet : « Ł » est
 * latin et pourtant absent, et `next/og` irait chercher une autre police sur Internet pour le dessiner.
 *
 * - NFKC ramène les lettres décoratives Unicode (« ℳ𝒾𝓈𝓀𝒾𝓃 ») aux lettres ordinaires ;
 * - tout tiret devient « - », et `/ | _ \ , ; :` deviennent une espace : « Anne–Sophie » ne se
 *   colle pas en « AnneSophie » ;
 * - une lettre absente de la police est ramenée à sa lettre de base (« ğ » → « g ») ou retirée ;
 * - 60 caractères au plus. Ne lève jamais.
 * Vide si rien ne s'imprime (aucune lettre ni aucun chiffre) : l'appelant refuse alors d'envoyer un
 * diplôme sans nom.
 * `nomAltere` dit si le résultat diffère du nom de la fiche.
 */
export function nomImprimable(brut: string | null | undefined): string {
  let sortie = "";
  for (const c of Array.from((brut ?? "").normalize("NFKC"))) {
    if (/\s/u.test(c)) sortie += " ";
    else if (/[\p{Pd}\u2212]/u.test(c)) sortie += "-";
    else if (/[\p{Pc}/|\\,;:]/u.test(c)) sortie += " ";
    else if (dessinable(c)) sortie += c;
    else sortie += sansAccent(c) ?? "";
  }
  const nom = Array.from(sortie.replace(/\s+/g, " ").trim()).slice(0, 60).join("");
  // « - », « . », « ' » ne sont pas un nom : sans une lettre ou un chiffre, rien ne s'imprime.
  return /[\p{L}\p{N}]/u.test(nom) ? nom : "";
}

/** Vrai si le diplôme n'écrira pas le nom de la fiche tel quel (lettre absente de la police, nom trop long). */
export function nomAltere(brut: string | null | undefined): boolean {
  return nomImprimable(brut) !== nomNormalise(brut);
}

export interface TexteAjuste {
  texte: string;
  taille: number;
}

/** Largeur d'un texte à `taille` px, d'après les largeurs d'avance de la police (sans crénage). */
export function largeurDuTexte(texte: string, taille: number): number {
  let milliemes = 0;
  for (const c of texte) milliemes += LARGEURS_MILLIEMES[c.codePointAt(0)!] ?? LARGEUR_PAR_DEFAUT;
  return (milliemes / 1000) * taille;
}

/**
 * Fait tenir un texte dans une largeur : taille d'abord (jusqu'à `TAILLE_MIN`), puis troncature
 * avec « … ». La largeur est MESURÉE sur la table de la police, avec une marge : mieux vaut un nom
 * un peu plus petit qu'un nom qui mord sur le mot suivant.
 */
export function ajusterTexte(texte: string, largeur: number, tailleDepart = TAILLE_TEXTE): TexteAjuste {
  const place = largeur * REMPLISSAGE;
  let taille = tailleDepart;
  while (taille > TAILLE_MIN && largeurDuTexte(texte, taille) > place) taille -= 1;
  if (largeurDuTexte(texte, taille) <= place) return { texte, taille };
  const lettres = Array.from(texte);
  while (lettres.length > 1 && largeurDuTexte(`${lettres.join("").trimEnd()}…`, taille) > place) lettres.pop();
  return { texte: `${lettres.join("").trimEnd()}…`, taille };
}
