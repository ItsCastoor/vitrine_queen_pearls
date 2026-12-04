import { config } from "dotenv";
config({ path: ".env.local" });

import mysql from "mysql2/promise";

/**
 * Crée la table des rappels de cours déjà postés.
 *
 * Même raison qu'ailleurs dans ce projet : `db:push` compare TOUT le schéma et
 * veut au passage réécrire chaque `bigint(20)` en `bigint`, ce qu'il classe en
 * « perte de données ». On applique donc uniquement l'additif.
 *
 * L'UNIQUE sur (occurrence_key, kind) n'est pas un confort : c'est la seule
 * chose qui garantit qu'un rappel ne part pas deux fois. La tâche planifiée
 * peut se déclencher deux fois de suite, la route peut être appelée à la main,
 * et rien de tout cela ne doit poster un doublon dans le salon.
 *
 * Rejouable sans risque : la table n'est créée que si elle n'existe pas, et
 * rien n'est amorcé.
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
    CREATE TABLE IF NOT EXISTS \`schedule_reminders\` (
      \`id\` bigint unsigned AUTO_INCREMENT NOT NULL,
      \`occurrence_key\` varchar(64) NOT NULL,
      \`kind\` varchar(16) NOT NULL,
      \`sent_at\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT \`schedule_reminders_id\` PRIMARY KEY(\`id\`),
      CONSTRAINT \`schedule_reminders_occurrence_kind\` UNIQUE(\`occurrence_key\`, \`kind\`)
    ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
  `);
  console.log("table schedule_reminders : en place");

  const [colonnes] = await conn.query<mysql.RowDataPacket[]>(
    "SHOW COLUMNS FROM `schedule_reminders`",
  );
  console.log("colonnes :", colonnes.map((c) => c.Field).join(", "));

  const [index] = await conn.query<mysql.RowDataPacket[]>(
    "SHOW INDEX FROM `schedule_reminders` WHERE Non_unique = 0",
  );
  const uniques = [...new Set(index.map((i) => i.Key_name))];
  console.log("contraintes d'unicite :", uniques.join(", "));

  const [nb] = await conn.query<mysql.RowDataPacket[]>(
    "SELECT COUNT(*) AS n FROM `schedule_reminders`",
  );
  console.log(`${nb[0].n} rappel(s) deja envoye(s) enregistre(s)`);

  await conn.end();
}

main();
