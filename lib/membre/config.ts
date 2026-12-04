import "server-only";
import { urlDuSiteOuDeLaRequete } from "@/lib/site";
import { CHEMIN_RETOUR, type ConfigOAuth } from "./oauth";

/** Le cookie qui lie le `state` au navigateur, le temps d'un aller-retour chez Discord. */
export const COOKIE_ETAT = "qp_membre_etat";
export const CHEMIN_COOKIE_ETAT = "/api/membre";

/**
 * La configuration OAuth, ou `null` si elle est incomplète.
 *
 * L'adresse de retour vient de `urlDuSiteOuDeLaRequete()` : le domaine de la
 * requête n'y sert qu'en repli, et sans risque ici — Discord n'accepte que les
 * adresses de retour déclarées dans le portail, une adresse fabriquée par un
 * en-tête `Host` falsifié serait refusée chez lui.
 */
export async function configOAuth(): Promise<ConfigOAuth | null> {
  const clientId = process.env.DISCORD_APPLICATION_ID;
  const clientSecret = process.env.DISCORD_CLIENT_SECRET;
  if (!clientId || !/^\d{17,20}$/.test(clientId) || !clientSecret) return null;
  const origine = (await urlDuSiteOuDeLaRequete()).origin;
  return { clientId, clientSecret, redirectUri: `${origine}${CHEMIN_RETOUR}` };
}
