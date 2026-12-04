import { config } from "dotenv";
config({ path: ".env.local" });

import mysql from "mysql2/promise";

/**
 * Crée les deux tables de l'espace membre :
 * - `staff_description_requests` : la description publique PROPOSÉE par un membre,
 *   en attente de l'administration ;
 * - `staff_private_infos` : ses infos privées, une ligne par info.
 *
 * Additif et rejouable : rien n'est créé deux fois, rien n'est modifié ni supprimé.
 * `--verifier` contrôle sans rien écrire (sortie 1 s'il manque quelque chose).
 *
 * Les deux tables ont une clé étrangère vers `staff` avec `ON DELETE CASCADE` :
 * supprimer une fiche emporte ses infos privées. Elles ne doivent pas survivre à
 * la personne qu'elles décrivent — c'est une question de vie privée, pas de ménage.
 *
 * En utf8mb4 EXPLICITEMENT : le serveur n'est pas en mode strict, et une table
 * née en utf8mb3 remplacerait chaque emoji d'une description par « ? », sans
 * aucune erreur (voir AGENTS.md, « Encodage de la base »).
 *
 * À lancer AVANT de déployer le code qui lit ces tables.
 */

const TABLES = {
  staff_description_requests: `
    CREATE TABLE IF NOT EXISTS \`staff_description_requests\` (
      \`id\` bigint unsigned AUTO_INCREMENT NOT NULL,
      \`staff_id\` bigint unsigned NOT NULL,
      \`discord_user_id\` varchar(20) NOT NULL,
      \`text\` text NOT NULL,
      \`status\` varchar(16) NOT NULL DEFAULT 'pending',
      \`reject_reason\` varchar(500) NULL,
      \`created_at\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`updated_at\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      CONSTRAINT \`staff_description_requests_id\` PRIMARY KEY(\`id\`),
      CONSTRAINT \`staff_description_requests_staff\` UNIQUE(\`staff_id\`),
      CONSTRAINT \`staff_description_requests_staff_fk\` FOREIGN KEY (\`staff_id\`)
        REFERENCES \`staff\`(\`id\`) ON DELETE CASCADE
    ) ENGINE=InnoDB CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
  `,
  staff_private_infos: `
    CREATE TABLE IF NOT EXISTS \`staff_private_infos\` (
      \`staff_id\` bigint unsigned NOT NULL,
      \`info_key\` varchar(64) NOT NULL,
      \`discord_user_id\` varchar(20) NOT NULL,
      \`value\` text NOT NULL,
      \`updated_at\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      CONSTRAINT \`staff_private_infos_pk\` PRIMARY KEY(\`staff_id\`, \`info_key\`),
      CONSTRAINT \`staff_private_infos_staff_fk\` FOREIGN KEY (\`staff_id\`)
        REFERENCES \`staff\`(\`id\`) ON DELETE CASCADE
    ) ENGINE=InnoDB CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
  `,
} as const;

/**
 * Colonnes ajoutées APRÈS la première création (tables nées le 1er octobre 2026,
 * encore vides) : le compte Discord qui a écrit chaque ligne. Ajoutées si elles
 * manquent, sans valeur par défaut — une table qui aurait déjà des lignes ferait
 * échouer l'ajout plutôt que d'attribuer ces lignes à un compte inventé.
 */
const COLONNES: { table: keyof typeof TABLES; colonne: string; ajout: string }[] = [
  {
    table: "staff_description_requests",
    colonne: "discord_user_id",
    ajout: "ALTER TABLE `staff_description_requests` ADD COLUMN `discord_user_id` varchar(20) NOT NULL AFTER `staff_id`",
  },
  {
    table: "staff_private_infos",
    colonne: "discord_user_id",
    ajout: "ALTER TABLE `staff_private_infos` ADD COLUMN `discord_user_id` varchar(20) NOT NULL AFTER `info_key`",
  },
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

  // Une clé étrangère exige InnoDB des deux côtés : sans lui, la création échoue.
  const [[staff]] = await conn.query<mysql.RowDataPacket[]>(
    "SELECT ENGINE AS moteur FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'staff'",
  );
  if (!staff) throw new Error("La table `staff` est introuvable.");
  if (String(staff.moteur).toLowerCase() !== "innodb") {
    throw new Error(`La table \`staff\` est en ${staff.moteur} : les clés étrangères demandent InnoDB.`);
  }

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

  for (const c of COLONNES) {
    const [existe] = await conn.query<mysql.RowDataPacket[]>(
      "SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?",
      [c.table, c.colonne],
    );
    if (existe.length > 0) continue;
    if (verifier) {
      manque++;
      console.log(`✘ ${c.table}.${c.colonne} manque.`);
      continue;
    }
    const [[{ n }]] = await conn.query<mysql.RowDataPacket[]>(`SELECT COUNT(*) AS n FROM \`${c.table}\``);
    if (Number(n) > 0) {
      throw new Error(`${c.table} a déjà ${n} ligne(s) : impossible d'ajouter ${c.colonne} sans inventer un auteur. À traiter à la main.`);
    }
    await conn.query(c.ajout);
    console.log(`✔ ${c.table}.${c.colonne} ajoutée.`);
  }

  await conn.end();
  if (verifier && manque > 0) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
