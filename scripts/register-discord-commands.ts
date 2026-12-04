import { config } from "dotenv";
config({ path: ".env.local" });

/**
 * Déclare les commandes slash auprès de Discord.
 *
 * À relancer à chaque fois qu'une commande change de nom, d'option ou de
 * description. Les commandes sont enregistrées SUR LE SERVEUR et non
 * globalement : elles sont alors disponibles immédiatement, là où les commandes
 * globales mettent jusqu'à une heure à se propager.
 *
 *   npm run discord:commands
 *
 * L'appel remplace l'ensemble des commandes du serveur : ce qui ne figure pas
 * dans ce fichier disparaît. C'est voulu — c'est ainsi qu'une commande retirée
 * du code cesse d'apparaître dans Discord.
 */

const OPTION_TEXTE = 3;

/**
 * Trois commandes, dont une seule pour les membres.
 *
 * Les membres passent d'abord par le panneau : un message public, posté une fois,
 * où tout se fait au bouton « Mes présences ». `/presences` ouvre la même chose,
 * pour qui préfère taper que chercher le panneau.
 *
 * `default_member_permissions: "0"` masque la commande à tout le monde sauf aux
 * administrateurs du serveur. Le filtrage fin par rôle se fait dans le code :
 * Discord ne sait filtrer que par permission, jamais par rôle nommé.
 *
 * Les anciennes `/absences` et `/panneau-absences` disparaissent au prochain
 * lancement de ce script (l'appel REMPLACE l'ensemble). D'ici là, le bot leur
 * répond de passer par le nouveau panneau.
 */
const COMMANDES = [
  {
    name: "panneau-presences",
    description: "Publier le panneau des présences dans ce salon (encadrement)",
    dm_permission: false,
    default_member_permissions: "0",
  },
  {
    name: "presences",
    description: "Mes présences de la semaine : choisir les activités où je viens",
    dm_permission: false,
  },
  {
    name: "presents",
    description: "Qui vient à chaque activité d'un jour (encadrement)",
    dm_permission: false,
    default_member_permissions: "0",
    options: [
      {
        name: "jour",
        description: "Jour à consulter — 12/10, 12/10/2026, demain, hier… Par défaut, aujourd'hui.",
        type: OPTION_TEXTE,
        required: false,
      },
    ],
  },
];

function exigee(nom: string): string {
  const v = process.env[nom];
  if (!v) {
    console.error(`✖ ${nom} manquant dans .env.local.`);
    if (nom === "DISCORD_BOT_TOKEN") {
      console.error("  Portail Discord → votre application → Bot → Reset Token.");
      console.error("  Le jeton ne s'affiche qu'une fois : copiez-le immédiatement.");
    }
    process.exit(1);
  }
  return v;
}

async function main() {
  const application = exigee("DISCORD_APPLICATION_ID");
  const serveur = exigee("DISCORD_GUILD_ID");
  const jeton = exigee("DISCORD_BOT_TOKEN");

  const url = `https://discord.com/api/v10/applications/${application}/guilds/${serveur}/commands`;

  const res = await fetch(url, {
    method: "PUT",
    headers: {
      Authorization: `Bot ${jeton}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(COMMANDES),
  });

  const texte = await res.text();

  if (!res.ok) {
    console.error(`✖ Discord a refusé (HTTP ${res.status}) :`);
    console.error(texte);
    if (res.status === 401) {
      console.error("\n  401 = jeton invalide. Vérifiez DISCORD_BOT_TOKEN,");
      console.error("  et qu'il n'est pas entouré de guillemets.");
    }
    if (res.status === 403) {
      console.error("\n  403 = le bot n'est pas sur ce serveur, ou sans la portée");
      console.error("  applications.commands. Réinvitez-le en cochant les deux portées.");
    }
    process.exit(1);
  }

  const enregistrees = JSON.parse(texte) as { name: string }[];
  console.log(`✔ ${enregistrees.length} commande(s) enregistrée(s) sur le serveur ${serveur} :`);
  for (const c of enregistrees) console.log(`    /${c.name}`);
  console.log("\n  Elles sont disponibles immédiatement dans Discord.");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
