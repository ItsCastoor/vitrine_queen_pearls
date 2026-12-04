import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { configOAuth, COOKIE_ETAT, CHEMIN_COOKIE_ETAT } from "@/lib/membre/config";
import { nouvelEtat, urlAutorisation } from "@/lib/membre/oauth";

/**
 * Départ de la connexion d'un membre : on l'envoie chez Discord, avec un `state`
 * que seul son navigateur connaît (cookie httpOnly, dix minutes, limité à
 * `/api/membre`). Le retour se fait sur `/api/membre/discord/retour`.
 */

export const dynamic = "force-dynamic";

export async function GET() {
  const cfg = await configOAuth();
  if (!cfg) redirect("/espace/connexion?erreur=configuration");

  const etat = nouvelEtat();
  (await cookies()).set(COOKIE_ETAT, etat, {
    httpOnly: true,
    // `lax` et non `strict` : le retour arrive de discord.com, par une navigation
    // d'un site à l'autre. En `strict`, le cookie n'y serait pas joint.
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 600,
    path: CHEMIN_COOKIE_ETAT,
  });
  redirect(urlAutorisation(cfg, etat));
}
