import type { Validation } from "@/lib/types";
import { normaliserTexte } from "./regles";

/**
 * Les infos privées d'un membre : il les remplit depuis son espace, et seule
 * l'administration les lit. Rien n'en paraît sur le site public.
 *
 * C'est la SEULE liste des champs : le formulaire du membre, l'écran de l'admin et
 * l'enregistrement la lisent tous. Ajouter un champ = ajouter une ligne ici, sans
 * migration (une ligne par info en base). Retirer un champ cache ses valeurs
 * déjà saisies sans les effacer : remis, il les retrouve.
 *
 * Une clé ne se renomme pas : les valeurs enregistrées y sont attachées.
 */

export interface ChampPrive {
  /** Lettres minuscules, chiffres et tirets : elle sert de nom de champ de formulaire. */
  cle: string;
  libelle: string;
  aide?: string;
  /** `ligne` : une seule ligne ; `paragraphe` : retours à la ligne permis. */
  type: "ligne" | "paragraphe";
  max: number;
}

export const INFOS_PRIVEES: readonly ChampPrive[] = [
  {
    cle: "anniversaire",
    libelle: "Date d'anniversaire",
    aide: "Le jour et le mois suffisent (par exemple 12 mars).",
    type: "ligne",
    max: 40,
  },
  {
    cle: "disponibilites",
    libelle: "Disponibilités habituelles",
    aide: "Les soirs où tu peux venir aux cours, en général.",
    type: "paragraphe",
    max: 500,
  },
  {
    cle: "note",
    libelle: "Un mot pour l'encadrement",
    aide: "Ce que tu veux que l'encadrement sache.",
    type: "paragraphe",
    max: 1000,
  },
];

export function champPrive(cle: string): ChampPrive | null {
  return INFOS_PRIVEES.find((c) => c.cle === cle) ?? null;
}

/**
 * Lit le formulaire des infos privées. Seules les clés de `INFOS_PRIVEES` sont
 * lues : un champ ajouté à la main dans la requête est ignoré, il n'atteint
 * jamais la base. Une valeur vide veut dire « effacer cette info ».
 */
export function lireInfosPrivees(lire: (cle: string) => unknown): Validation<Map<string, string>> {
  const valeurs = new Map<string, string>();
  for (const champ of INFOS_PRIVEES) {
    let v = normaliserTexte(lire(champ.cle));
    if (champ.type === "ligne") v = v.replace(/\s*\n\s*/g, " ");
    if (v.length > champ.max) {
      return { ok: false, erreur: `« ${champ.libelle} » fait ${v.length} caractères : ${champ.max} au plus.` };
    }
    valeurs.set(champ.cle, v);
  }
  return { ok: true, valeur: valeurs };
}
