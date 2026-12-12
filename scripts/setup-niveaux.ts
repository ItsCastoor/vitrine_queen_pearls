import { config } from "dotenv";
config({ path: ".env.local" });

import mysql from "mysql2/promise";

/**
 * Installe ce que demandent les niveaux et le Dictionnaire (`npm run db:setup-niveaux`) :
 * - la table `figures` (une entrée par figure ou base de dressage, rangée par niveau) ;
 * - la colonne `staff.niveau` (`debutant`, `intermediaire` ou `avance`, facultative).
 *
 * Additif et rejouable : rien n'est créé deux fois, rien n'est modifié ni supprimé, et AUCUNE
 * fiche n'est classée d'office — le niveau de chacun se pose dans l'admin (une fiche sans niveau
 * compte comme « débutant » pour ce qu'elle voit). `--verifier` contrôle sans rien écrire
 * (sortie 1 s'il manque quelque chose). En utf8mb4 EXPLICITEMENT, comme les autres tables :
 * le serveur n'est pas en mode strict et une table née en utf8mb3 remplacerait les emojis par « ? ».
 *
 * À lancer AVANT de déployer le code qui lit la colonne : un `select()` de `staff` la demande, et
 * son absence ferait échouer TOUTES les lectures de fiches (équipe, présences, espace membre).
 */

const TABLES: Record<string, string> = {
  figures: `
    CREATE TABLE IF NOT EXISTS \`figures\` (
      \`id\` bigint unsigned AUTO_INCREMENT NOT NULL,
      \`name\` varchar(191) NOT NULL,
      \`kind\` varchar(16) NOT NULL DEFAULT 'figure',
      \`level\` varchar(16) NOT NULL,
      \`description\` text NULL,
      \`image_url\` varchar(512) NULL,
      \`video_url\` varchar(512) NULL,
      \`sort_order\` int NOT NULL DEFAULT 0,
      \`is_published\` tinyint(1) NOT NULL DEFAULT 1,
      \`created_at\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`updated_at\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      CONSTRAINT \`figures_id\` PRIMARY KEY(\`id\`),
      INDEX \`figures_level\` (\`level\`, \`sort_order\`)
    ) ENGINE=InnoDB CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
  `,
};

const COLONNES_STAFF: { colonne: string; ajout: string }[] = [
  { colonne: "niveau", ajout: "ALTER TABLE `staff` ADD COLUMN `niveau` varchar(16) NULL" },
];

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

  for (const [nom, creation] of Object.entries(TABLES)) {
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
    await conn.query(creation);
    console.log(`✔ ${nom} créée.`);
  }

  for (const c of COLONNES_STAFF) {
    const [existe] = await conn.query<mysql.RowDataPacket[]>(
      "SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'staff' AND COLUMN_NAME = ?",
      [c.colonne],
    );
    if (existe.length > 0) {
      console.log(`• staff.${c.colonne} déjà présente.`);
      continue;
    }
    if (verifier) {
      manque++;
      console.log(`✘ staff.${c.colonne} manque.`);
      continue;
    }
    await conn.query(c.ajout);
    console.log(`✔ staff.${c.colonne} ajoutée.`);
  }

  await conn.end();
  if (verifier && manque > 0) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
