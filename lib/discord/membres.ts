import "server-only";
import { userAgent } from "@/lib/discord/reactions";
import { messageSansSecret } from "@/lib/discord/secret";

/**
 * Les membres du serveur Discord, pour lier une fiche à son compte.
 *
 * Demande la permission privilégiée « Server Members Intent », à cocher dans le
 * portail développeur (Bot). Sans elle, Discord répond 403 : on le dit, et
 * l'écran se contente des comptes qui ont déjà annoncé une présence.
 *
 * Ne lève jamais : un Discord muet ne doit pas emporter la page de l'admin.
 */

export interface MembreDiscord {
  id: string;
  /** Surnom de serveur, sinon nom d'affichage, sinon identifiant : l'ordre du bot. */
  pseudo: string;
  /** L'identifiant « @nom » du compte, unique sur Discord. */
  username: string | null;
  noms: string[];
}

export type LectureMembres = { ok: true; membres: MembreDiscord[] } | { ok: false; raison: string };

interface MembreBrut {
  nick?: string | null;
  user?: { id: string; username?: string; global_name?: string | null; bot?: boolean };
}

const PAGE = 1000;
/** Garde-fou : un club ne dépasse pas quelques centaines de membres. */
const PAGES_MAX = 10;

export async function membresDuServeur(): Promise<LectureMembres> {
  const token = process.env.DISCORD_BOT_TOKEN;
  const serveur = process.env.DISCORD_GUILD_ID;
  if (!token || !serveur) return { ok: false, raison: "Bot Discord non configuré (DISCORD_BOT_TOKEN, DISCORD_GUILD_ID)." };

  const membres: MembreDiscord[] = [];
  let apres = "0";
  try {
    for (let page = 0; page < PAGES_MAX; page++) {
      const res = await fetch(
        `https://discord.com/api/v10/guilds/${serveur}/members?limit=${PAGE}&after=${apres}`,
        {
          headers: { Authorization: `Bot ${token}`, "User-Agent": userAgent() },
          signal: AbortSignal.timeout(5000),
          cache: "no-store",
        },
      );
      if (res.status === 403) {
        return {
          ok: false,
          raison: "Discord refuse la liste des membres : cochez « Server Members Intent » dans le portail développeur (onglet Bot).",
        };
      }
      if (!res.ok) return { ok: false, raison: `Discord a répondu ${res.status}.` };

      const lot = (await res.json()) as MembreBrut[];
      for (const m of lot) {
        const u = m.user;
        if (!u?.id || u.bot) continue;
        const noms = [m.nick, u.global_name, u.username].filter((n): n is string => !!n);
        membres.push({ id: u.id, pseudo: noms[0] ?? u.id, username: u.username ?? null, noms });
      }
      if (lot.length < PAGE) break;
      apres = lot[lot.length - 1]?.user?.id ?? apres;
    }
    return { ok: true, membres };
  } catch (err) {
    console.error("[membres] lecture impossible", messageSansSecret(err, token));
    return { ok: false, raison: "Discord n'a pas répondu à temps." };
  }
}
