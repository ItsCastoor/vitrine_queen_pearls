import { getTableColumns, sql, type SQL } from "drizzle-orm";
import type { MySqlColumn, MySqlTable } from "drizzle-orm/mysql-core";

/**
 * Construction des requêtes d'ordre, sans connexion ni `server-only` : c'est ce
 * qui permet de générer la requête exacte dans un script et de l'essayer sur une
 * copie temporaire de la table.
 */

export function colonnesOrdre(table: MySqlTable): { id: MySqlColumn; sortOrder: MySqlColumn } {
  const c = getTableColumns(table) as Record<string, MySqlColumn>;
  if (!c.id || !c.sortOrder) throw new Error("Table sans colonnes id / sortOrder.");
  return { id: c.id, sortOrder: c.sortOrder };
}

/** Rang 1, 2, 3… dans l'ordre des identifiants, en UNE instruction : tout ou rien. */
export function requeteOrdre(table: MySqlTable, ids: readonly number[]): SQL {
  const c = colonnesOrdre(table);
  const cas = sql.join(
    ids.map((id, i) => sql`WHEN ${id} THEN ${i + 1}`),
    sql` `,
  );
  const liste = sql.join(
    ids.map((id) => sql`${id}`),
    sql`, `,
  );
  return sql`UPDATE ${table} SET ${c.sortOrder} = CASE ${c.id} ${cas} END WHERE ${c.id} IN (${liste})`;
}
