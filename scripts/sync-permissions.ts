import { config } from "dotenv";
config({ path: ".env.local" });

import mysql from "mysql2/promise";
import { ALL_MODULES } from "../lib/auth/modules";

/**
 * Accorde à un rôle tous les modules déclarés dans `lib/auth/modules.ts`.
 *
 * Pourquoi ce script existe : un module ajouté à `ALL_MODULES` n'existe que
 * dans le code. Tant qu'aucune ligne `role_permissions` ne le mentionne,
 * `requirePermission()` le refuse — y compris au Superadmin, qui se retrouve
 * renvoyé vers /admin sans explication. L'oubli est silencieux et coûte une
 * demi-heure de recherche ; ce script le rend réparable en une commande.
 *
 * Rejouable sans risque : on n'insère que ce qui manque.
 *
 * Les clés présentes en base mais absentes du code sont signalées, jamais
 * supprimées : elles peuvent appartenir à une branche en cours, et une
 * suppression automatique ferait perdre un réglage sans qu'on l'ait demandé.
 *
 *   npm run db:sync-permissions              → rôle « Superadmin »
 *   npm run db:sync-permissions -- --role=2  → rôle d'identifiant 2
 *   npm run db:sync-permissions -- --role=Moderateur
 */

type Ligne = { id: number; name: string };

function cibleDemandee(): string {
  const arg = process.argv.find((a) => a.startsWith("--role="));
  return arg ? arg.slice("--role=".length) : "Superadmin";
}

async function main() {
  const conn = await mysql.createConnection({
    host: process.env.DB_HOST ?? "127.0.0.1",
    port: Number(process.env.DB_PORT ?? 3307),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
  });

  const cible = cibleDemandee();
  const [roles] = await conn.query<mysql.RowDataPacket[]>("SELECT id, name FROM roles");
  const liste = roles as unknown as Ligne[];

  const role = /^\d+$/.test(cible)
    ? liste.find((r) => r.id === Number(cible))
    : liste.find((r) => r.name.toLowerCase() === cible.toLowerCase());

  if (!role) {
    console.error(
      `✖ Aucun rôle « ${cible} ». Rôles existants : ${
        liste.map((r) => `${r.name} (id ${r.id})`).join(", ") || "aucun"
      }`,
    );
    await conn.end();
    process.exit(1);
  }

  const [rows] = await conn.query<mysql.RowDataPacket[]>(
    "SELECT module_key FROM role_permissions WHERE role_id = ?",
    [role.id],
  );
  const enBase = new Set((rows as { module_key: string }[]).map((r) => r.module_key));
  const attendus = ALL_MODULES.map((m) => m.key);

  const manquants = attendus.filter((k) => !enBase.has(k));
  const orphelins = [...enBase].filter((k) => !attendus.includes(k as (typeof attendus)[number]));

  if (manquants.length === 0) {
    console.log(`✔ Rôle « ${role.name} » : les ${attendus.length} modules sont déjà accordés.`);
  } else {
    await conn.query(
      `INSERT INTO role_permissions (role_id, module_key) VALUES ${manquants
        .map(() => "(?, ?)")
        .join(", ")}`,
      manquants.flatMap((k) => [role.id, k]),
    );
    console.log(`✔ Rôle « ${role.name} » : ${manquants.length} module(s) accordé(s).`);
    for (const k of manquants) {
      console.log(`    + ${k} — ${ALL_MODULES.find((m) => m.key === k)?.label}`);
    }
  }

  if (orphelins.length > 0) {
    console.log(
      `\n⚠ ${orphelins.length} clé(s) en base sans module correspondant dans le code : ${orphelins.join(
        ", ",
      )}`,
    );
    console.log("  Sans effet sur l'accès. À supprimer à la main si le module n'existe plus.");
  }

  if (manquants.length > 0) {
    console.log(
      "\n→ Les permissions sont figées dans le cookie de session : déconnectez-vous et",
    );
    console.log("  reconnectez-vous pour que les nouveaux modules apparaissent.");
  }

  await conn.end();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
