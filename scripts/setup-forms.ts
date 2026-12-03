import { config } from "dotenv";
config({ path: ".env.local" });

import mysql from "mysql2/promise";

/**
 * Crée la table `form_definitions` (formulaires dynamiques éditables depuis
 * l'admin). Idempotent : peut être relancé sans risque. Ne touche à aucune autre
 * table et n'écrit aucune donnée : tant qu'un formulaire n'a pas été modifié dans
 * l'admin, c'est sa version d'origine (dans le code) qui s'affiche.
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
    CREATE TABLE IF NOT EXISTS \`form_definitions\` (
      \`form_key\` varchar(64) NOT NULL,
      \`definition\` longtext NOT NULL,
      \`updated_at\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      CONSTRAINT \`form_definitions_form_key\` PRIMARY KEY(\`form_key\`)
    ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
  `);
  console.log("✔ Table form_definitions prête.");

  await conn.end();
  console.log("\n✨ Terminé — les formulaires sont éditables depuis /admin/formulaires.");
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
