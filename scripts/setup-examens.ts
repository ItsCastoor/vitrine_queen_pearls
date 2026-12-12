import { config } from "dotenv";
config({ path: ".env.local" });

import mysql from "mysql2/promise";

/**
 * Installe les tables des examens de niveau (`npm run db:setup-examens`) :
 * - `exams` : un examen passé par une fiche (niveau, date, évaluatrice, résultat…) ;
 * - `exam_items` : les lignes de sa grille, photographiées à la création.
 *
 * Additif et rejouable : rien n'est créé deux fois, rien n'est modifié ni supprimé. `--verifier`
 * contrôle sans rien écrire (sortie 1 s'il manque quelque chose). En utf8mb4 EXPLICITEMENT, comme les
 * autres tables : le serveur n'est pas en mode strict et une table née en utf8mb3 remplacerait les
 * emojis par « ? ».
 *
 * Les deux clés étrangères sont en `ON DELETE CASCADE` : supprimer une fiche emporte ses examens,
 * supprimer un examen emporte sa grille.
 *
 * À lancer AVANT de déployer le code qui lit ces tables (l'écran des examens les interroge).
 */

const TABLES: Record<string, string> = {
  exams: `
    CREATE TABLE IF NOT EXISTS \`exams\` (
      \`id\` bigint unsigned AUTO_INCREMENT NOT NULL,
      \`staff_id\` bigint unsigned NOT NULL,
      \`level\` varchar(16) NOT NULL,
      \`exam_date\` date NOT NULL,
      \`evaluator\` varchar(191) NULL,
      \`horse\` varchar(191) NULL,
      \`place\` varchar(191) NULL,
      \`observations\` text NULL,
      \`result\` varchar(24) NULL,
      \`with_grid\` tinyint(1) NOT NULL DEFAULT 1,
      \`manual_note_tenths\` int NULL,
      \`validated_at\` timestamp NULL DEFAULT NULL,
      \`diploma_sent_at\` timestamp NULL DEFAULT NULL,
      \`diploma_message_id\` varchar(32) NULL,
      \`created_at\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`updated_at\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      CONSTRAINT \`exams_id\` PRIMARY KEY(\`id\`),
      INDEX \`exams_staff\` (\`staff_id\`, \`exam_date\`),
      CONSTRAINT \`exams_staff_fk\` FOREIGN KEY (\`staff_id\`)
        REFERENCES \`staff\`(\`id\`) ON DELETE CASCADE
    ) ENGINE=InnoDB CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
  `,
  exam_items: `
    CREATE TABLE IF NOT EXISTS \`exam_items\` (
      \`id\` bigint unsigned AUTO_INCREMENT NOT NULL,
      \`exam_id\` bigint unsigned NOT NULL,
      \`figure_id\` bigint unsigned NULL,
      \`label\` varchar(191) NOT NULL,
      \`kind\` varchar(16) NOT NULL DEFAULT 'figure',
      \`rating\` varchar(16) NULL,
      \`sort_order\` int NOT NULL DEFAULT 0,
      CONSTRAINT \`exam_items_id\` PRIMARY KEY(\`id\`),
      INDEX \`exam_items_exam\` (\`exam_id\`, \`sort_order\`),
      CONSTRAINT \`exam_items_exam_fk\` FOREIGN KEY (\`exam_id\`)
        REFERENCES \`exams\`(\`id\`) ON DELETE CASCADE
    ) ENGINE=InnoDB CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
  `,
};

// L'ordre compte : `exam_items` référence `exams`.
const ORDRE = ["exams", "exam_items"];

async function main() {
  const verifier = process.argv.includes("--verifier");
  const conn = await mysql.createConnection({
    host: process.env.DB_HOST ?? "127.0.0.1",
    port: Number(process.env.DB_PORT ?? 3307),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    charset: "utf8mb4",
  });

  let manque = 0;

  for (const nom of ORDRE) {
    const [existe] = await conn.query<mysql.RowDataPacket[]>(
      "SELECT TABLE_COLLATION AS c FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?",
      [nom],
    );
    if (existe.length > 0) {
      const enc = String(existe[0].c);
      if (!enc.startsWith("utf8mb4")) {
        manque++;
        // Sortie non nulle : la chaîne `db:setup-planning` s'arrête ici plutôt que de laisser croire à un succès.
        process.exitCode = 1;
        console.log(`✘ ${nom} existe, mais en ${enc} : la convertir (ALTER TABLE ${nom} CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci), puis relancer.`);
      } else {
        console.log(`• ${nom} déjà présente (${enc}).`);
      }
      continue;
    }
    if (verifier) {
      manque++;
      console.log(`✘ ${nom} manque.`);
      continue;
    }
    await conn.query(TABLES[nom]);
    console.log(`✔ ${nom} créée.`);
  }

  await conn.end();
  if (verifier && manque > 0) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
