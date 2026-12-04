import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { staff } from "@/lib/db/schema";
import { configOAuth, COOKIE_ETAT, CHEMIN_COOKIE_ETAT } from "@/lib/membre/config";
import { etatValide, identiteDiscord } from "@/lib/membre/oauth";
import { ouvrirSessionMembre } from "@/lib/membre/session";

/**
 * Retour de Discord après la connexion d'un membre.
 *
 * Route PUBLIQUE (`proxy.ts` ne filtre que `/admin`) : elle ne fait confiance à
 * rien de ce qu'elle reçoit. Le `state` doit être celui du cookie posé au départ,
 * le code est échangé côté serveur avec le secret de l'application, et l'identité
 * vient de Discord lui-même — jamais d'un paramètre de l'adresse.
 *
 * N'entre que le compte relié à une fiche ACTIVE (`staff.discord_user_id`) : chaque
 * membre a la sienne dès son admission. Les autres repartent avec une explication.
 *
 * Les erreurs repartent en CODE dans l'adresse ; c'est la page qui rédige le
 * message — un texte libre dans l'URL laisserait fabriquer un lien qui affiche
 * n'importe quoi.
 */

export const dynamic = "force-dynamic";

async function issue(params: URLSearchParams, etatAttendu: string | undefined): Promise<string> {
  if (!etatValide(params.get("state"), etatAttendu)) return "/espace/connexion?erreur=etat";
  // Refus sur l'écran de Discord (« Annuler ») : rien d'anormal.
  if (params.get("error")) return "/espace/connexion?erreur=annule";

  const code = params.get("code");
  if (!code) return "/espace/connexion?erreur=discord";

  const cfg = await configOAuth();
  if (!cfg) return "/espace/connexion?erreur=configuration";

  const resultat = await identiteDiscord(code, cfg);
  if (!resultat.ok) {
    console.error("[espace] connexion Discord en echec :", resultat.raison);
    return "/espace/connexion?erreur=discord";
  }
  const { id, pseudo } = resultat.identite;

  try {
    const [fiche] = await db
      .select({ isActive: staff.isActive })
      .from(staff)
      .where(eq(staff.discordUserId, id))
      .limit(1);
    if (!fiche) return "/espace/connexion?erreur=sans-fiche";
    if (!fiche.isActive) return "/espace/connexion?erreur=inactive";
  } catch (e) {
    console.error("[espace] lecture de la fiche impossible :", e);
    return "/espace/connexion?erreur=indisponible";
  }

  await ouvrirSessionMembre(id, pseudo);
  return "/espace";
}

export async function GET(request: NextRequest) {
  const jar = await cookies();
  const attendu = jar.get(COOKIE_ETAT)?.value;
  // À usage unique, quoi qu'il arrive ensuite : un `state` ne se rejoue pas.
  jar.delete({ name: COOKIE_ETAT, path: CHEMIN_COOKIE_ETAT });

  // `redirect` lève : il reste hors de tout try (doc locale, redirect.md).
  redirect(await issue(request.nextUrl.searchParams, attendu));
}
