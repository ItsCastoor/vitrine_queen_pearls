import { config } from "dotenv";
config({ path: ".env.local" });

import mysql from "mysql2/promise";

/**
 * Fait respecter l'invariant « une fiche sans photo n'existe pas ».
 *
 * Pourquoi un script à part, et pas une ligne de plus dans `setup-reports.ts` :
 * celui-ci ne fait que des `CREATE TABLE IF NOT EXISTS`, son contrat est d'être
 * additif et rejouable sans jamais rien détruire. Un `DELETE` qui s'exécuterait
 * à chaque mise en place du schéma n'a pas sa place là.
 *
 * Une fiche ne porte que des photos : sans photo elle ne porte rien, et une
 * ligne vide mentait de trois façons — le panneau refusait de supprimer
 * l'activité, le garde-fou la comptait, et une fiche masquée devenue vide
 * gardait son `is_published = 0` en perdant son interrupteur. Le code ne peut
 * plus en créer ; ce script solde celles qu'une version antérieure aurait
 * laissées, et sert ensuite de contrôle de santé.
 *
 * CE QU'IL REFUSE DE FAIRE : supprimer une ligne qui porte encore du texte dans
 * `title` ou `content`. Ces colonnes sont dormantes — le texte d'une séance est
 * sa description — mais une version du projet y a écrit des comptes rendus. Les
 * effacer serait détruire le seul exemplaire d'un texte que personne ne relit
 * plus. Le script les signale et les laisse en place : c'est à une personne de
 * décider.
 *
 *   npm run db:clean-reports              supprime
 *   npm run db:clean-reports -- --verifier n'écrit rien, se contente de dire
 *
 * Rejouable : un second passage ne trouve plus rien à faire.
 */

const VERIFIER_SEULEMENT = process.argv.includes("--verifier");

interface Ligne {
  id: number;
  occurrence_key: string;
  date: string;
  title: string | null;
  content: string | null;
  is_published: number;
  photos: number;
}

async function main() {
  const conn = await mysql.createConnection({
    host: process.env.DB_HOST ?? "127.0.0.1",
    port: Number(process.env.DB_PORT ?? 3307),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    // Les colonnes `date` reviennent en chaîne « YYYY-MM-DD », comme partout
    // ailleurs dans ce projet. Sans cela mysql2 rend un `Date`, que le fuseau
    // du serveur décale — et un script qui affiche « Tue Mar 02 2027 … GMT+0100 »
    // pour une date stockée « 2027-03-02 » a déjà commencé à mentir.
    dateStrings: true,
  });

  const [lignes] = await conn.query<(Ligne & mysql.RowDataPacket)[]>(
    `SELECT r.id, r.occurrence_key, r.date, r.title, r.content, r.is_published,
            (SELECT COUNT(*) FROM schedule_report_images i WHERE i.report_id = r.id) AS photos
       FROM schedule_reports r
       ORDER BY r.id`,
  );

  const aDuTexte = (l: Ligne) =>
    Boolean(l.title?.trim()) || Boolean(l.content?.trim());

  const vides = lignes.filter((l) => Number(l.photos) === 0);
  const aGarder = vides.filter(aDuTexte);
  const aSupprimer = vides.filter((l) => !aDuTexte(l));

  console.log(`${lignes.length} fiche(s) en base, dont ${vides.length} sans photo.`);

  if (aGarder.length > 0) {
    console.log(`\n${aGarder.length} ligne(s) sans photo mais AVEC du texte — laissées en place :`);
    for (const l of aGarder) {
      const extrait = String(l.content ?? l.title ?? "").replace(/\s+/g, " ").slice(0, 120);
      console.log(`  #${l.id} ${l.occurrence_key} (${l.date}) : ${JSON.stringify(extrait)}`);
    }
    console.log("  Ce texte n'est affiché nulle part : la modale montre la description de la");
    console.log("  séance. Le recopier dans la description avant de supprimer la ligne à la main.");
  }

  if (aSupprimer.length > 0) {
    console.log(`\n${aSupprimer.length} ligne(s) vide(s) à supprimer :`);
    for (const l of aSupprimer) {
      console.log(`  #${l.id} ${l.occurrence_key} (${l.date})`);
    }
    if (!VERIFIER_SEULEMENT) {
      const ids = aSupprimer.map((l) => l.id);
      const trous = ids.map(() => "?").join(",");
      await conn.query(`DELETE FROM schedule_reports WHERE id IN (${trous})`, ids);
      console.log(`  -> ${ids.length} supprimée(s).`);
    }
  }

  // L'inverse du problème : des images dont la fiche a disparu. Aucune clé
  // étrangère ne l'empêche, et elles ne seraient jamais lues.
  const [orphelines] = await conn.query<mysql.RowDataPacket[]>(
    `SELECT i.id, i.report_id, i.url FROM schedule_report_images i
       LEFT JOIN schedule_reports r ON r.id = i.report_id
      WHERE r.id IS NULL`,
  );
  if (orphelines.length > 0) {
    console.log(`\n${orphelines.length} image(s) dont la fiche a disparu :`);
    for (const o of orphelines) console.log(`  #${o.id} fiche=${o.report_id} ${o.url}`);
    if (!VERIFIER_SEULEMENT) {
      await conn.query(
        `DELETE i FROM schedule_report_images i
           LEFT JOIN schedule_reports r ON r.id = i.report_id
          WHERE r.id IS NULL`,
      );
      console.log(`  -> ${orphelines.length} supprimée(s). Les fichiers restent sur le disque,`);
      console.log(`     comme pour toutes les images du site.`);
    }
  }

  const rienAFaire = aSupprimer.length === 0 && orphelines.length === 0;
  console.log(
    rienAFaire
      ? "\n=> Rien a nettoyer : l'invariant est respecte."
      : VERIFIER_SEULEMENT
        ? "\n=> Verification seule, rien n'a ete ecrit. Relancer sans --verifier pour nettoyer."
        : "\n=> Termine.",
  );

  await conn.end();
}

main();
