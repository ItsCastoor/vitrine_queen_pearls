/**
 * Adresse publique du site — la logique, sans Next ni `server-only`, pour être
 * testée seule (`npm run test:site`). Voir `lib/site.ts`.
 */

export type Environnement = Readonly<Record<string, string | undefined>>;

const CLES = ["SITE_URL", "NEXT_PUBLIC_SITE_URL"] as const;

function estLocal(hote: string): boolean {
  return /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(hote);
}

/**
 * L'origine déclarée dans l'environnement, ou `null`.
 *
 * Une valeur locale est ignorée en production : c'est exactement ce qui avait
 * été figé au build, et une adresse en « localhost » envoyée à Discord ne mène
 * nulle part.
 */
export function origineDeclaree(env: Environnement, production: boolean): string | null {
  for (const cle of CLES) {
    const brut = env[cle]?.trim();
    if (!brut) continue;
    try {
      const u = new URL(brut);
      if (u.protocol !== "http:" && u.protocol !== "https:") continue;
      if (production && estLocal(u.host)) continue;
      return u.origin;
    } catch {
      // Valeur illisible : on essaie la clé suivante.
    }
  }
  return null;
}

/**
 * L'origine d'après la requête reçue (derrière le reverse-proxy). Hors local,
 * toujours en https : le site n'est servi qu'ainsi, et un en-tête de protocole
 * absent ou faux ne doit pas produire des images en http que les plateformes
 * refusent.
 */
export function origineDeLaRequete(entete: (nom: string) => string | null): string | null {
  const hote = (entete("x-forwarded-host") ?? entete("host"))?.split(",")[0]?.trim();
  if (!hote || !/^[a-z0-9.-]+(:\d+)?$/i.test(hote) && !estLocal(hote)) return null;
  if (estLocal(hote)) {
    const proto = entete("x-forwarded-proto")?.split(",")[0]?.trim() === "https" ? "https" : "http";
    return `${proto}://${hote}`;
  }
  return `https://${hote}`;
}
