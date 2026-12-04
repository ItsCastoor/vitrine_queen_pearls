import { config } from "dotenv";
config({ path: ".env.local" });

import mysql from "mysql2/promise";

/**
 * Crée les tables des comptes rendus de séance.
 *
 * Additif et rejouable, comme les autres scripts de ce projet : `db:push`
 * compare tout le schéma et veut réécrire chaque `bigint(20)` en `bigint`, ce
 * qu'il classe en « perte de données ».
 *
 * Rien n'est amorcé : un compte rendu n'a de sens qu'écrit par quelqu'un.
 */

async function main() {
  const conn = await mysql.createConnection({
    host: process.env.DB_HOST ?? "127.0.0.1",
    port: Number(process.env.DB_PORT ?? 3307),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
  });

  await conn.execute(`
    CREATE TABLE IF NOT EXISTS \`schedule_reports\` (
      \`id\` bigint unsigned AUTO_INCREMENT NOT NULL,
      \`occurrence_key\` varchar(64) NOT NULL,
      \`date\` date NOT NULL,
      \`slot_id\` bigint unsigned,
      \`override_id\` bigint unsigned,
      \`title\` varchar(191),
      \`content\` text,
      \`is_published\` boolean NOT NULL DEFAULT true,
      \`created_at\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`updated_at\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      CONSTRAINT \`schedule_reports_id\` PRIMARY KEY(\`id\`),
      CONSTRAINT \`schedule_reports_occurrence\` UNIQUE(\`occurrence_key\`),
      INDEX \`schedule_reports_date\` (\`date\`),
      INDEX \`schedule_reports_slot\` (\`slot_id\`),
      INDEX \`schedule_reports_override\` (\`override_id\`)
    ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
  `);
  console.log("✔ Table schedule_reports prête.");

  await conn.execute(`
    CREATE TABLE IF NOT EXISTS \`schedule_report_images\` (
      \`id\` bigint unsigned AUTO_INCREMENT NOT NULL,
      \`report_id\` bigint unsigned NOT NULL,
      \`url\` varchar(512) NOT NULL,
      \`caption\` varchar(255),
      \`sort_order\` int NOT NULL DEFAULT 0,
      \`created_at\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT \`schedule_report_images_id\` PRIMARY KEY(\`id\`),
      INDEX \`schedule_report_images_report\` (\`report_id\`, \`sort_order\`)
    ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
  `);
  console.log("✔ Table schedule_report_images prête.");

  const [fiches] = await conn.query<mysql.RowDataPacket[]>(
    "SELECT COUNT(*) AS n FROM `schedule_reports`",
  );
  const [images] = await conn.query<mysql.RowDataPacket[]>(
    "SELECT COUNT(*) AS n FROM `schedule_report_images`",
  );
  console.log(`  ${fiches[0].n} fiche(s), ${images[0].n} photo(s).`);

  await conn.end();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
