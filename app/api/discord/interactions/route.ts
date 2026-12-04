import { NextResponse, type NextRequest } from "next/server";
import { signatureValide } from "@/lib/discord/verify";
import { Interaction, Reponse, listeRoles, type InteractionRecue } from "@/lib/discord/protocole";
import { traiter } from "@/lib/discord/bot-presences";
import { depotPresences } from "@/lib/discord/depot-presences";
import { estIdDiscord } from "@/lib/discord/ids";
import { maintenantIci } from "@/lib/dates";

/**
 * Point d'entrée des interactions Discord.
 *
 * Discord appelle cette URL à chaque commande, clic ou choix dans un menu.
 * Aucun processus permanent n'est nécessaire : tout ce que fait ce bot passe
 * par des interactions, et une interaction est une requête HTTP.
 *
 * Cette route est PUBLIQUE — `proxy.ts` ne filtre que `/admin/:path*`. Sa seule
 * défense est la signature Ed25519, vérifiée avant toute lecture du contenu :
 * sans elle, l'URL serait un droit d'écriture dans la base ouvert sur Internet.
 *
 * Discord teste d'ailleurs cette défense : il envoie exprès des requêtes mal
 * signées au moment d'enregistrer l'URL, et refuse celle qui les accepte.
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Réponse éphémère, hors du module de logique : elle sert aux pannes. */
function panne(texte: string) {
  return NextResponse.json({
    type: Reponse.MESSAGE,
    data: { content: texte, flags: 1 << 6 },
  });
}

export async function POST(request: NextRequest) {
  // Le corps BRUT, avant tout parsing : la signature porte sur ces octets
  // exacts. Un aller-retour par JSON réordonne les clés et l'invalide.
  const corps = await request.text();

  const ok = signatureValide(
    corps,
    request.headers.get("x-signature-ed25519"),
    request.headers.get("x-signature-timestamp"),
    process.env.DISCORD_PUBLIC_KEY ?? "",
  );
  if (!ok) {
    return new NextResponse("signature invalide", { status: 401 });
  }

  let interaction: InteractionRecue;
  try {
    interaction = JSON.parse(corps);
  } catch {
    return new NextResponse("corps illisible", { status: 400 });
  }

  // Le ping de vérification d'URL. Il arrive avant toute commande, et Discord
  // le rejoue régulièrement : s'il échoue, l'URL est retirée de l'application.
  if (interaction.type === Interaction.PING) {
    return NextResponse.json({ type: Reponse.PONG });
  }

  const salon = process.env.DISCORD_SALON_ABSENCES ?? "";

  try {
    const reponse = await traiter(interaction, depotPresences, {
      rolesDeclarer: listeRoles(process.env.DISCORD_ROLES_DECLARER),
      rolesLister: listeRoles(process.env.DISCORD_ROLES_LISTER),
      rolesPanneau: listeRoles(process.env.DISCORD_ROLES_PANNEAU),
      // Nom historique : c'est désormais le salon du panneau des PRÉSENCES.
      salonAutorise: estIdDiscord(salon) ? salon : null,
      // L'heure de Paris, lue ici et nulle part dans la logique : « commencée »
      // se juge au mur, et le bot reste testable à n'importe quelle heure.
      maintenant: maintenantIci(),
    });
    return NextResponse.json(reponse);
  } catch (err) {
    // Une erreur non rattrapée deviendrait « L'application n'a pas répondu »,
    // message qui ne dit rien à personne. On préfère l'écrire dans le journal
    // du serveur et rendre une phrase utile. C'est aussi là qu'arrive une base
    // injoignable : la semaine se lit en strict, jamais remplacée par du vide.
    //
    // La phrase ne promet pas que rien n'a été écrit : l'erreur peut survenir en
    // relisant, APRÈS un enregistrement réussi. Elle renvoie donc vérifier.
    console.error("[discord] interaction en echec :", err);
    return panne(
      "Une erreur est survenue de notre côté. Réessaie dans un instant, puis vérifie tes présences avec « Mes présences » — si cela persiste, préviens un responsable.",
    );
  }
}
