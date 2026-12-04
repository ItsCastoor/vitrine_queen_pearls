import { config } from "dotenv";
config({ path: ".env.local" });

import mysql from "mysql2/promise";

/**
 * Ajoute aux fiches « Équipe & membres » le compte Discord qui les relie à leurs
 * absences.
 *
 * Additif et rejouable : la colonne et l'index ne sont créés que s'ils manquent.
 * Même raison qu'ailleurs pour ne pas passer par `db:push`, qui voudrait
 * réécrire chaque `bigint(20)`.
 *
 * À lancer AVANT de déployer le code qui lit la colonne : sans elle, la lecture
 * des fiches échoue, et la page publique de l'équipe retombe sur une liste vide.
 */

async function main() {
  const conn = await mysql.createConnection({
    host: process.env.DB_HOST ?? "127.0.0.1",
    port: Number(process.env.DB_PORT ?? 3307),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    charset: "utf8mb4",
  });

  await conn.query(
    "ALTER TABLE `staff` ADD COLUMN IF NOT EXISTS `discord_user_id` varchar(20) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL",
  );
  // Plusieurs NULL restent permis par un index unique : seules les fiches liées
  // sont contraintes.
  await conn.query(
    "CREATE UNIQUE INDEX IF NOT EXISTS `staff_discord_user_id` ON `staff` (`discord_user_id`)",
  );

  const [[etat]] = await conn.query<mysql.RowDataPacket[]>(
    "SELECT COUNT(*) AS fiches, COUNT(`discord_user_id`) AS liees FROM `staff`",
  );
  console.log(`✔ Colonne staff.discord_user_id prête — ${etat.liees} fiche(s) liée(s) sur ${etat.fiches}.`);

  await conn.end();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
