/**
 * Ajoute des réactions sous un message que le bot vient de poster.
 *
 * NE LÈVE JAMAIS, et par construction : chaque itération entière — pause,
 * adresse, requête, lecture de la réponse — vit dans son `try`. C'est la
 * propriété qui compte le plus ici. L'appelant a déjà posté le rappel et l'a
 * enregistré comme envoyé ; si l'échec d'une réaction remontait jusqu'au
 * `catch` de l'envoi, la réservation serait rendue et le passage suivant
 * reposterait le message entier — une permission manquante produirait des
 * doublons dans le salon. Un échec ici se RAPPORTE, il ne se propage pas.
 *
 * Les réactions partent l'une après l'autre, jamais en parallèle. C'est la
 * meilleure chance qu'elles s'affichent dans l'ordre ✅ ❌ ❓ — la documentation
 * de Discord ne garantit pas l'ordre d'affichage, mais des requêtes parallèles
 * le rendraient aléatoire à coup sûr — et c'est ce que demande la limite de débit.
 *
 * Deux permissions sont nécessaires dans le salon : « Voir les anciens
 * messages », toujours, et « Ajouter des réactions », parce que le bot est le
 * premier à utiliser chaque emoji sur le message qu'il vient de poster.
 *
 * `fetch` et l'attente sont injectés : c'est ce qui rend testables les refus et
 * la limite de débit sans Discord.
 */

import { origineDeclaree, type Environnement } from "../site-core";
import { messageSansSecret } from "./secret";

const DISCORD_API = "https://discord.com/api/v10";

/**
 * Espacement entre deux réactions. Discord ne publie pas de chiffre pour ce
 * point d'entrée : c'est une précaution, et le 429 est géré si elle ne suffit pas.
 */
const PAUSE_MS = 350;

/** Au-delà, on n'attend pas : mieux vaut une réaction manquante qu'une tâche bloquée. */
const ATTENTE_MAX_MS = 3000;

/**
 * Délai maximal d'une requête. Sans lui, un Discord qui ne répond plus ferait
 * attendre chaque réaction plusieurs minutes, et les rappels suivants du même
 * passage attendraient derrière un simple détail visuel.
 */
const DELAI_REQUETE_MS = 5000;

/** Valable pour Discord, qui n'ouvre pas l'adresse : repli quand `SITE_URL` n'est pas déclarée. */
const ADRESSE_NEUTRE = "https://example.org";

/**
 * En-tête exigé par la documentation de Discord pour tout appel de bot, de la
 * forme `DiscordBot (url, version)` : sans User-Agent valide, une requête « peut
 * être bloquée ». L'adresse est celle du site, lue à CHAQUE appel — jamais figée
 * dans le code ni au chargement du module.
 *
 * Elle passe par `site-core` et non par `urlDuSite()` : `lib/site.ts` porte
 * `server-only`, qui ferait échouer `npm run test:rappels`.
 */
export function userAgent(env: Environnement = process.env): string {
  const adresse = origineDeclaree(env, env.NODE_ENV === "production") ?? ADRESSE_NEUTRE;
  return `DiscordBot (${adresse}, 1.0)`;
}

export interface ResultatReactions {
  ajoutees: string[];
  echecs: { emoji: string; raison: string }[];
}

export interface DependancesReactions {
  fetch: typeof fetch;
  attendre: (ms: number) => Promise<void>;
}

const parDefaut: DependancesReactions = {
  fetch: (...args) => fetch(...args),
  attendre: (ms) => new Promise((fin) => setTimeout(fin, ms)),
};

export async function ajouterReactions(
  cible: { salon: string; messageId: string; token: string },
  emojis: readonly string[],
  dependances: DependancesReactions = parDefaut,
): Promise<ResultatReactions> {
  const resultat: ResultatReactions = { ajoutees: [], echecs: [] };

  const requete = (url: string) =>
    dependances.fetch(url, {
      method: "PUT",
      headers: { Authorization: `Bot ${cible.token}`, "User-Agent": userAgent() },
      signal: AbortSignal.timeout(DELAI_REQUETE_MS),
    });

  for (const [i, emoji] of emojis.entries()) {
    try {
      if (i > 0) await dependances.attendre(PAUSE_MS);

      // L'emoji DOIT être encodé dans l'URL : Discord répond sinon
      // « Unknown Emoji » (10014).
      const url = `${DISCORD_API}/channels/${cible.salon}/messages/${cible.messageId}/reactions/${encodeURIComponent(emoji)}/@me`;

      let res = await requete(url);

      // Limite de débit : Discord dit combien attendre, en secondes. On attend
      // une fois si c'est raisonnable, puis on renonce sans insister — en
      // gardant le délai demandé, qui est la seule chose utile pour comprendre.
      if (res.status === 429) {
        const corps = (await res.json().catch(() => null)) as { retry_after?: number } | null;
        const secondes = Number(corps?.retry_after ?? 1);
        const attente = Math.ceil(secondes * 1000);
        if (Number.isFinite(attente) && attente <= ATTENTE_MAX_MS) {
          await dependances.attendre(attente);
          res = await requete(url);
        } else {
          resultat.echecs.push({
            emoji,
            raison: `429 : limite de débit, Discord demandait ${Number.isFinite(secondes) ? `${secondes} s` : "un délai illisible"}`,
          });
          continue;
        }
      }

      if (res.ok) {
        resultat.ajoutees.push(emoji);
      } else {
        const detail = (await res.text().catch(() => "")).slice(0, 200);
        resultat.echecs.push({ emoji, raison: `${res.status}${detail ? ` : ${detail}` : ""}` });
      }
    } catch (err) {
      resultat.echecs.push({ emoji, raison: messageSansSecret(err, cible.token) });
    }
  }

  return resultat;
}
