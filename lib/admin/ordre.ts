import { asc, desc, getTableColumns, type SQL } from "drizzle-orm";
import type { MySqlTable } from "drizzle-orm/mysql-core";

/**
 * Le tri d'une liste d'affichage, TOUJOURS départagé.
 *
 * Tant que personne n'a rien réordonné, toutes les lignes valent 0 : sans
 * départage, l'admin et le site pouvaient montrer deux ordres différents.
 * `ancien` range à rang égal les plus anciennes d'abord, `recent` les plus
 * récentes. Les listes qui s'affichent sur le site passent toutes par ici.
 */
export function triOrdonne(table: MySqlTable, departage: "ancien" | "recent" = "ancien"): SQL[] {
  const colonnes = getTableColumns(table);
  const { sortOrder, id } = colonnes;
  if (!sortOrder || !id) throw new Error("triOrdonne : la table n'a pas de colonnes `sort_order` et `id`.");
  return [asc(sortOrder), departage === "recent" ? desc(id) : asc(id)];
}
