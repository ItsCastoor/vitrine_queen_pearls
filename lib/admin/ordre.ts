import "server-only";
import { asc, desc, sql, type SQL } from "drizzle-orm";
import type { MySqlTable } from "drizzle-orm/mysql-core";
import { db } from "@/lib/db/client";
import { getResource, type ResourceDef } from "@/lib/admin/registry";
import { lireIdentifiants, memesIdentifiants } from "@/lib/admin/ordre-core";
import { colonnesOrdre as colonnes, requeteOrdre } from "@/lib/admin/ordre-sql";

/**
 * Ordre d'affichage : lecture, rang d'une nouvelle ligne, enregistrement.
 *
 * `sort_order` n'est plus saisi à la main — un nombre à taper ne dit pas où la
 * ligne atterrit — mais réglé par glisser-déposer dans la liste de l'admin.
 */

/**
 * Le tri, TOUJOURS départagé. Tant que personne n'a rien glissé, toutes les
 * lignes valent 0 : sans départage, l'admin et le site pouvaient montrer deux
 * ordres différents, et la liste qu'on réordonne n'aurait pas été celle du site.
 * Le site passe par la même règle (voir `lib/data.ts`).
 */
export function triOrdonne(table: MySqlTable, departage: "ancien" | "recent" = "ancien"): SQL[] {
  const c = colonnes(table);
  return [asc(c.sortOrder), departage === "recent" ? desc(c.id) : asc(c.id)];
}

/** Rang d'une ligne créée : après toutes les autres, là où on l'attend. */
export async function prochainRang(table: MySqlTable): Promise<number> {
  const c = colonnes(table);
  const [ligne] = await db
    .select({ max: sql<number | null>`MAX(${c.sortOrder})` })
    .from(table);
  return Number(ligne?.max ?? 0) + 1;
}

export type ResultatOrdre = { ok: true } | { ok: false; erreur: string };

export function ressourceOrdonnable(resourceKey: string): ResourceDef | null {
  const resource = getResource(resourceKey);
  return resource?.ordre ? resource : null;
}

/**
 * Écrit l'ordre reçu : rang 1, 2, 3… dans l'ordre des identifiants.
 *
 * Refuse une liste qui ne désigne pas exactement les lignes en base (voir
 * `memesIdentifiants`). Une seule instruction UPDATE : l'ordre s'applique en
 * entier ou pas du tout.
 */
export async function enregistrerOrdre(resourceKey: string, recus: unknown): Promise<ResultatOrdre> {
  const resource = ressourceOrdonnable(resourceKey);
  if (!resource) return { ok: false, erreur: "Cette liste ne se réordonne pas." };

  const ids = lireIdentifiants(recus);
  if (!ids) return { ok: false, erreur: "Ordre illisible : rien n'a été enregistré." };

  const c = colonnes(resource.table);
  const enBase = await db.select({ id: c.id }).from(resource.table);
  if (!memesIdentifiants(ids, enBase.map((l) => Number(l.id)))) {
    return {
      ok: false,
      erreur:
        "La liste a changé depuis l'ouverture de la page (ajout ou suppression) : rien n'a été enregistré. Recharge la page et recommence.",
    };
  }
  if (ids.length === 0) return { ok: true };

  await db.execute(requeteOrdre(resource.table, ids));
  return { ok: true };
}
