import { config } from "dotenv";
config({ path: ".env.local" });

import { origineDeclaree } from "@/lib/site-core";
import { verdictDuPassage } from "@/lib/schedule/passage";

/**
 * Un passage de la tâche planifiée des rappels : appelle `/api/cron/rappels`.
 *
 *   npm run rappels:appeler                       passage réel
 *   npm run rappels:appeler -- --blanc            essai à blanc : rien posté, rien écrit
 *   npm run rappels:appeler -- --url=https://…    autre adresse (par défaut : l'adresse du site)
 *
 * Pourquoi un script plutôt qu'un `curl` : le planificateur du panneau ne lance que
 * npm, node, npx ou php, et surtout la route répond HTTP 200 même quand un envoi a
 * échoué. Ce script lit son rapport (`lib/schedule/passage.ts`) et sort en ERREUR
 * quand un rappel n'est pas vraiment parti — sinon la tâche resterait verte devant
 * un salon muet.
 *
 * Le secret vient de l'environnement (`CRON_SECRET`), jamais de la ligne de
 * commande : un argument finit dans la liste des processus et les journaux. Il
 * voyage dans l'en-tête `x-cron-secret`, pas dans l'adresse.
 *
 * L'adresse appelée est l'adresse PUBLIQUE en https, sans redirection suivie : c'est
 * le chemin que l'on veut vérifier, reverse-proxy compris. Une redirection n'est pas
 * suivie (elle ferait « réussir » la tâche sans avoir appelé la route) et sort en erreur.
 */

const DELAI_MS = 60_000;

async function main() {
  const args = process.argv.slice(2);
  const blanc = args.includes("--blanc");
  const url = args.find((a) => a.startsWith("--url="))?.slice("--url=".length);

  const secret = process.env.CRON_SECRET;
  if (!secret) {
    console.error("✖ CRON_SECRET absent de l'environnement : la route refuserait tout.");
    process.exit(1);
  }

  const origine = url ?? origineDeclaree(process.env, true);
  if (!origine) {
    console.error("✖ Adresse du site inconnue : renseigner SITE_URL (ou NEXT_PUBLIC_SITE_URL), ou passer --url=.");
    process.exit(1);
  }

  const cible = new URL("/api/cron/rappels", origine);
  if (blanc) cible.searchParams.set("blanc", "oui");

  let res: Response;
  try {
    res = await fetch(cible, {
      method: "POST",
      headers: { "x-cron-secret": secret },
      redirect: "manual",
      signal: AbortSignal.timeout(DELAI_MS),
    });
  } catch (err) {
    console.error(`✖ ${cible.origin} injoignable :`, err instanceof Error ? err.message : err);
    process.exit(1);
  }

  if (res.status >= 300 && res.status < 400) {
    console.error(
      `✖ Redirection (HTTP ${res.status}) vers ${res.headers.get("location") ?? "?"} : la route n'a PAS été appelée. ` +
        "Appeler l'adresse finale en https.",
    );
    process.exit(1);
  }

  const corps = await res.json().catch(() => null);
  const verdict = verdictDuPassage(res.status, corps);
  for (const l of verdict.lignes) console.log(l);

  // À blanc, le JSON complet montre le message exact qui serait posté.
  if (blanc && res.ok) console.log(JSON.stringify(corps, null, 2));

  if (verdict.echec) {
    console.error("✖ Passage en échec : voir ci-dessus.");
    process.exit(1);
  }
  console.log(`✔ ${cible.origin}${cible.pathname}${blanc ? " (à blanc)" : ""}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
