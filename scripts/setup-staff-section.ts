import { config } from "dotenv";
config({ path: ".env.local" });

import mysql from "mysql2/promise";

/**
 * Sépare les fiches « Équipe & membres » en staff et membres (`staff.is_staff`).
 *
 * Additif et rejouable. À la CRÉATION de la colonne seulement, elle est remplie
 * d'après le grade : tout ce qui n'est pas « Membre » est du staff (Dirigeante,
 * Gérante, Instructrice, Staff…). Relancé ensuite, le script ne touche plus à rien :
 * il écraserait les choix faits depuis dans l'admin.
 *
 * À lancer AVANT de déployer le code qui lit la colonne : sans elle, la lecture des
 * fiches échoue, et la page « Équipe & membres » retombe sur une liste vide.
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

  const [colonnes] = await conn.query<mysql.RowDataPacket[]>(
    "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'staff' AND COLUMN_NAME = 'is_staff'",
  );

  if (colonnes.length === 0) {
    await conn.query("ALTER TABLE `staff` ADD COLUMN `is_staff` tinyint(1) NOT NULL DEFAULT 0 AFTER `is_active`");
    const [res] = await conn.query<mysql.ResultSetHeader>(
      "UPDATE `staff` SET `is_staff` = 1 WHERE LOWER(TRIM(`role`)) <> 'membre'",
    );
    console.log(`✔ Colonne staff.is_staff créée — ${res.affectedRows} fiche(s) classée(s) dans le staff d'après leur grade.`);
  } else {
    console.log("• Colonne staff.is_staff déjà présente : rien n'est reclassé.");
  }

  const [lignes] = await conn.query<mysql.RowDataPacket[]>(
    "SELECT name, role, is_staff FROM `staff` ORDER BY is_staff DESC, sort_order, id",
  );
  for (const l of lignes) console.log(`  ${l.is_staff ? "staff " : "membre"}  ${l.name} — ${l.role}`);

  await conn.end();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
