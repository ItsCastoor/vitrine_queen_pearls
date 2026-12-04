import "server-only";
import { headers } from "next/headers";
import { origineDeclaree, origineDeLaRequete } from "./site-core";

/**
 * Adresse publique du site, lue AU MOMENT DE LA REQUÊTE.
 *
 * Ne jamais écrire `process.env.NEXT_PUBLIC_SITE_URL` dans le code serveur :
 * Next REMPLACE ce texte par sa valeur au build, y compris côté serveur. Le build
 * de production avait été fait sans la variable, et le site annonçait
 * « http://localhost:3000 » partout — images des aperçus de partage invisibles
 * sur Discord, liens des rappels et des notifications morts. Lue par une clé
 * variable, elle ne l'est plus : c'est la valeur du serveur en marche qui compte.
 */
export function urlDuSite(): string | null {
  return origineDeclaree(process.env, process.env.NODE_ENV === "production");
}

/**
 * L'environnement, sinon le domaine par lequel la page a été demandée.
 *
 * Ce repli n'est permis que lorsque le résultat RETOURNE À CELUI QUI A FAIT LA
 * REQUÊTE : les métadonnées d'une page, un lien d'invitation affiché à
 * l'administratrice qui l'a créé. Un en-tête `Host` se falsifie, et ne trompe
 * alors que son auteur. Un lien ENVOYÉ AILLEURS — notification Discord après une
 * candidature, rappel de cours — laisserait un inconnu y glisser l'adresse de
 * son choix : ceux-là passent par `urlDuSite()` seul.
 */
export async function urlDuSiteOuDeLaRequete(): Promise<URL> {
  const declaree = urlDuSite();
  if (declaree) return new URL(declaree);
  try {
    const h = await headers();
    const origine = origineDeLaRequete((nom) => h.get(nom));
    if (origine) return new URL(origine);
  } catch {
    // Hors requête (build) : repli local.
  }
  return new URL("http://localhost:3000");
}
