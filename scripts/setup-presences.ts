import { config } from "dotenv";
config({ path: ".env.local" });

import mysql from "mysql2/promise";

/**
 * Installe ce que demandent les présences et leur suivi (`npm run db:setup-presences`) :
 * - la table `presences` ;
 * - les tables `semaines_excusees` et `deuxiemes_chances` (clé étrangère vers
 *   `staff`, `ON DELETE CASCADE` : elles disparaissent avec la fiche) ;
 * - quatre colonnes de suivi sur `staff` : `arrivee_le`, `essai_jusqu_au`, `depart`,
 *   `depart_le` (toutes facultatives).
 *
 * Additif et rejouable : rien n'est créé deux fois, rien n'est modifié ni supprimé.
 * `--verifier` contrôle sans rien écrire (sortie 1 s'il manque quelque chose). En
 * utf8mb4 EXPLICITEMENT : le serveur n'est pas en mode strict, et une table née en
 * utf8mb3 remplacerait chaque emoji d'un pseudo par « ? » sans un mot (AGENTS.md,
 * « Encodage de la base »).
 *
 * À lancer AVANT de déployer le code qui lit ces tables et colonnes.
 */

const TABLES: Record<string, string> = {
  presences: `
    CREATE TABLE IF NOT EXISTS \`presences\` (
      \`id\` bigint unsigned AUTO_INCREMENT NOT NULL,
      \`discord_user_id\` varchar(20) NOT NULL,
      \`discord_username\` varchar(100) NOT NULL,
      \`occurrence_key\` varchar(64) NOT NULL,
      \`date\` date NOT NULL,
      \`created_at\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT \`presences_id\` PRIMARY KEY(\`id\`),
      CONSTRAINT \`presences_compte_activite\` UNIQUE(\`discord_user_id\`, \`occurrence_key\`),
      INDEX \`presences_date\` (\`date\`)
    ) ENGINE=InnoDB CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
  `,
  semaines_excusees: `
    CREATE TABLE IF NOT EXISTS \`semaines_excusees\` (
      \`id\` bigint unsigned AUTO_INCREMENT NOT NULL,
      \`staff_id\` bigint unsigned NOT NULL,
      \`lundi\` date NOT NULL,
      \`motif\` varchar(191) NULL,
      \`created_at\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT \`semaines_excusees_id\` PRIMARY KEY(\`id\`),
      CONSTRAINT \`semaines_excusees_fiche_lundi\` UNIQUE(\`staff_id\`, \`lundi\`),
      CONSTRAINT \`semaines_excusees_staff_fk\` FOREIGN KEY (\`staff_id\`)
        REFERENCES \`staff\`(\`id\`) ON DELETE CASCADE
    ) ENGINE=InnoDB CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
  `,
  deuxiemes_chances: `
    CREATE TABLE IF NOT EXISTS \`deuxiemes_chances\` (
      \`id\` bigint unsigned AUTO_INCREMENT NOT NULL,
      \`staff_id\` bigint unsigned NOT NULL,
      \`lundi\` date NOT NULL,
      \`created_at\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT \`deuxiemes_chances_id\` PRIMARY KEY(\`id\`),
      CONSTRAINT \`deuxiemes_chances_fiche_lundi\` UNIQUE(\`staff_id\`, \`lundi\`),
      CONSTRAINT \`deuxiemes_chances_staff_fk\` FOREIGN KEY (\`staff_id\`)
        REFERENCES \`staff\`(\`id\`) ON DELETE CASCADE
    ) ENGINE=InnoDB CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
  `,
};

const COLONNES_STAFF: { colonne: string; ajout: string }[] = [
  { colonne: "arrivee_le", ajout: "ALTER TABLE `staff` ADD COLUMN `arrivee_le` date NULL" },
  { colonne: "essai_jusqu_au", ajout: "ALTER TABLE `staff` ADD COLUMN `essai_jusqu_au` date NULL" },
  { colonne: "depart", ajout: "ALTER TABLE `staff` ADD COLUMN `depart` varchar(16) NULL" },
  { colonne: "depart_le", ajout: "ALTER TABLE `staff` ADD COLUMN `depart_le` date NULL" },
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
