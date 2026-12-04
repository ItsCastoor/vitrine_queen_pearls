import { config } from "dotenv";
config({ path: ".env.local" });

import mysql from "mysql2/promise";

/**
 * Crée les tables de l'emploi du temps (`npm run db:setup-schedule`).
 *
 * Pourquoi un script plutôt que `db:push` : drizzle-kit compare TOUT le schéma
 * et veut au passage réécrire chaque `bigint(20)` en `bigint` — un reliquat de
 * largeur d'affichage MySQL, sans rapport, qu'il classe en « perte de données ».
 * On applique donc uniquement l'additif.
 *
 * Rien n'est amorcé par défaut : le club a vidé son emploi du temps le
 * 30 octobre 2026 pour le saisir à la main depuis l'admin. Les sept créneaux de
 * l'ancien programme (`PROGRAMME`) reviendraient sur le site, dans l'obligation
 * des deux activités par semaine et dans les rappels @everyone de 18 h. Ils ne
 * s'ajoutent que sur demande explicite : `npm run db:setup-schedule -- --amorcer`
 * (programme d'exemple, jamais sur le site réel).
 *
 * Rejouable sans risque : les tables sont créées si absentes, et même avec
 * `--amorcer` le programme n'est posé que si aucun créneau n'existe — relancer
 * le script n'écrase jamais un programme déjà saisi.
 *
 * Les colonnes `mentions` (qui le rappel de 18 h prévient) s'ajoutent APRÈS coup,
 * aux tables déjà installées : à lancer AVANT de déployer le code qui les lit. Dans
 * ce sens-là c'est sans danger — l'ancien code ignore une colonne qu'il ne connaît
 * pas — alors que l'ordre inverse ferait échouer toute lecture du programme.
 */

/** Colonnes ajoutées après la première installation, sans valeur par défaut (null = « ne rien dire »). */
const COLONNES: { table: string; colonne: string; ajout: string }[] = [
  {
    table: "schedule_slots",
    colonne: "mentions",
    ajout: "ALTER TABLE `schedule_slots` ADD COLUMN `mentions` varchar(500) NULL",
  },
  {
    table: "schedule_overrides",
    colonne: "mentions",
    ajout: "ALTER TABLE `schedule_overrides` ADD COLUMN `mentions` varchar(500) NULL",
  },
];

const PROGRAMME = [
  { jour: 1, titre: "Dressage partenariat", categorie: "dressage" },
  { jour: 2, titre: "Cross", categorie: "saut" },
  { jour: 3, titre: "Activité libre / Balade", categorie: "libre" },
  { jour: 4, titre: "Dressage", categorie: "dressage" },
  { jour: 5, titre: "Tournage club / Série", categorie: "tournage" },
  { jour: 6, titre: "Activité libre", categorie: "libre" },
  { jour: 7, titre: "Balade partenariat", categorie: "balade" },
];

async function main() {
  // Avant la connexion : une option mal écrite (`--amorcer` sans ses deux tirets,
  // `--amorce`) ne doit pas passer pour « pas d'option » et sembler avoir réussi.
  const inconnus = process.argv.slice(2).filter((a) => a !== "--amorcer");
  if (inconnus.length > 0) {
    throw new Error(
      `${inconnus.length > 1 ? "arguments inconnus" : "argument inconnu"} : ${inconnus.join(", ")}, rien n'a été modifié. Accepté : --amorcer.`,
    );
  }
  const amorcer = process.argv.includes("--amorcer");

  const conn = await mysql.createConnection({
    host: process.env.DB_HOST ?? "127.0.0.1",
    port: Number(process.env.DB_PORT ?? 3307),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
  });

  await conn.execute(`
    CREATE TABLE IF NOT EXISTS \`schedule_slots\` (
      \`id\` bigint unsigned AUTO_INCREMENT NOT NULL,
      \`title\` varchar(191) NOT NULL,
      \`description\` text,
      \`day_of_week\` int NOT NULL,
      \`start_time\` varchar(5) NOT NULL,
      \`end_time\` varchar(5),
      \`category\` varchar(32) NOT NULL DEFAULT 'autre',
      \`interval_weeks\` int NOT NULL DEFAULT 1,
      \`anchor_date\` date,
      \`starts_on\` date,
      \`ends_on\` date,
      \`is_active\` boolean NOT NULL DEFAULT true,
      \`created_at\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
      \`updated_at\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      CONSTRAINT \`schedule_slots_id\` PRIMARY KEY(\`id\`),
      INDEX \`schedule_slots_day\` (\`day_of_week\`)
    ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
  `);
  console.log("✔ Table schedule_slots prête.");

  await conn.execute(`
    CREATE TABLE IF NOT EXISTS \`schedule_overrides\` (
      \`id\` bigint unsigned AUTO_INCREMENT NOT NULL,
      \`slot_id\` bigint unsigned,
      \`date\` date NOT NULL,
      \`action\` enum('cancel','replace','add') NOT NULL,
      \`title\` varchar(191),
      \`description\` text,
      \`start_time\` varchar(5),
      \`end_time\` varchar(5),
      \`category\` varchar(32),
      \`reason\` varchar(191),
      \`created_at\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT \`schedule_overrides_id\` PRIMARY KEY(\`id\`),
      INDEX \`schedule_overrides_date\` (\`date\`),
      INDEX \`schedule_overrides_slot\` (\`slot_id\`)
    ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
  `);
  console.log("✔ Table schedule_overrides prête.");

  for (const c of COLONNES) {
    const [existe] = await conn.execute<mysql.RowDataPacket[]>(
      "SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?",
      [c.table, c.colonne],
    );
    if (existe.length > 0) {
      console.log(`• ${c.table}.${c.colonne} déjà présente.`);
      continue;
    }
    await conn.execute(c.ajout);
    console.log(`✔ ${c.table}.${c.colonne} ajoutée.`);
  }

  const [rows] = await conn.execute<mysql.RowDataPacket[]>(
    "SELECT COUNT(*) AS n FROM `schedule_slots`",
  );
  const existants = Number(rows[0]?.n ?? 0);

  if (existants > 0) {
    console.log(`• Programme déjà saisi (${existants} créneaux) — rien n'est amorcé.`);
  } else if (!amorcer) {
    console.log("• Aucun créneau amorcé : le programme se saisit depuis l'admin (/admin/emploi-du-temps).");
    console.log("  Programme d'exemple (jamais sur le site réel) : npm run db:setup-schedule -- --amorcer");
  } else {
    for (const p of PROGRAMME) {
      await conn.execute(
        "INSERT INTO `schedule_slots` (`title`, `day_of_week`, `start_time`, `end_time`, `category`) VALUES (?, ?, '21:00', '22:30', ?)",
        [p.titre, p.jour, p.categorie],
      );
    }
    console.log(`✔ ${PROGRAMME.length} créneaux amorcés à 21h00, modifiables depuis l'admin.`);
  }

  await conn.end();
  console.log("\nBase à jour pour l'emploi du temps.");
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
