import "server-only";
import { envoyerDiplome, type ResultatDiplome } from "./diplomes";
import type { NiveauId } from "../niveaux";

/**
 * Le branchement de `diplomes.ts` sur l'environnement du serveur : jeton du bot et
 * `DISCORD_SALON_DIPLOMES` (l'identifiant du salon où le bot poste). Aucun identifiant ne s'écrit dans
 * le code. NE LÈVE JAMAIS, comme ce qu'elle enveloppe ; tout échec est journalisé (`[diplomes] …`),
 * sans jamais écrire le jeton.
 */
export async function publierDiplome(p: {
  mentionId: string | null | undefined;
  niveau: NiveauId;
  dateExamen: string;
  png: Uint8Array;
}): Promise<ResultatDiplome> {
  const r = await envoyerDiplome({
    salon: process.env.DISCORD_SALON_DIPLOMES,
    token: process.env.DISCORD_BOT_TOKEN,
    ...p,
  });
  if (r.etat !== "ok") console.error(`[diplomes] envoi (${r.etat}) :`, r.details.join(" | "));
  return r;
}
