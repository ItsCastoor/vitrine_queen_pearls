import "server-only";

export interface DiscordEmbed {
  title: string;
  description?: string;
  color?: number;
  url?: string;
  fields?: { name: string; value: string; inline?: boolean }[];
  footer?: { text: string };
  timestamp?: string;
}

/**
 * Envoie un embed vers un webhook Discord.
 * Si webhookUrl est absent/vide ou si l'envoi échoue, on n'interrompt jamais la
 * soumission de l'utilisateur : la candidature, le message ou la demande est déjà
 * enregistré. L'échec, lui, ne passe plus sous silence — un webhook supprimé,
 * révoqué ou saturé (400, 404, 429) laissait le staff sans aucune alerte, et rien
 * ne le disait. On journalise le STATUT seul : ni le corps de la réponse, ni
 * l'adresse du webhook (elle porte son jeton), ni le message d'une erreur réseau
 * (il peut la citer).
 *
 * `allowed_mentions: { parse: [] }` : un encadré ne notifie personne, mais un champ
 * saisi par le public pourrait y mettre « @everyone » ; Discord n'en tient alors
 * aucun compte, quoi que contienne le texte. Aucun appelant n'a besoin de mentionner
 * quelqu'un par cette voie (vérifié : le corps n'a pas de `content`).
 */
export async function notifyDiscord(
  webhookUrl: string | undefined,
  embed: DiscordEmbed,
): Promise<void> {
  if (!webhookUrl) return;

  try {
    const reponse = await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        embeds: [{ ...embed, timestamp: new Date().toISOString() }],
        allowed_mentions: { parse: [] },
      }),
    });
    if (!reponse.ok) {
      console.error("[discord] notification refusée, statut", reponse.status);
    }
  } catch {
    console.error("[discord] notification impossible (réseau)");
  }
}
