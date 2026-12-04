import { randomBytes, timingSafeEqual } from "node:crypto";
import { estIdDiscord } from "@/lib/discord/ids";

/**
 * Connexion par Discord (OAuth2, « authorization code »).
 *
 * Module sans base ni Next : le réseau est INJECTÉ (`fetcher`), ce qui rend chaque
 * refus testable sans Discord (`npm run test:espace`).
 *
 * On ne demande que `identify` : l'identifiant et le nom du compte, rien d'autre —
 * ni e-mail, ni serveurs, ni droit d'agir au nom de la personne. Le jeton reçu ne
 * sert qu'à lire cette identité, une fois, et n'est jamais conservé.
 */

export const DISCORD_API = "https://discord.com/api/v10";
const AUTORISATION = "https://discord.com/oauth2/authorize";

/** Le chemin de retour, à déclarer À L'IDENTIQUE dans le portail développeur (OAuth2 → Redirects). */
export const CHEMIN_RETOUR = "/api/membre/discord/retour";

/** Délai maximal de chaque appel à Discord : une page de connexion ne doit pas pendre. */
const DELAI_MS = 8000;

export interface ConfigOAuth {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}

/** Une valeur imprévisible, liée au navigateur par un cookie : la parade au CSRF de connexion. */
export function nouvelEtat(): string {
  return randomBytes(32).toString("base64url");
}

/**
 * Le `state` revenu de Discord est-il celui que CE navigateur a reçu au départ ?
 *
 * Sans ce contrôle, un inconnu pourrait faire aboutir chez quelqu'un d'autre un
 * retour fabriqué avec SON propre code, et le connecter à son compte à elle.
 * Comparaison à durée constante.
 */
export function etatValide(recu: string | null | undefined, attendu: string | null | undefined): boolean {
  if (!recu || !attendu) return false;
  const a = Buffer.from(recu);
  const b = Buffer.from(attendu);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function urlAutorisation(cfg: Pick<ConfigOAuth, "clientId" | "redirectUri">, etat: string): string {
  const url = new URL(AUTORISATION);
  url.search = new URLSearchParams({
    response_type: "code",
    client_id: cfg.clientId,
    scope: "identify",
    state: etat,
    redirect_uri: cfg.redirectUri,
    // Sans écran d'accord à chaque connexion, une fois la première donnée.
    prompt: "none",
  }).toString();
  return url.toString();
}

export interface IdentiteDiscord {
  id: string;
  /** Nom d'affichage, sinon nom du compte : ce qu'on écrira dans le pseudo d'une présence. */
  pseudo: string;
}

export type ResultatIdentite = { ok: true; identite: IdentiteDiscord } | { ok: false; raison: string };

type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

/**
 * Échange le code contre un jeton, puis lit l'identité du compte.
 *
 * Ne lève jamais : chaque échec rend une raison, écrite dans le journal du serveur
 * par l'appelant. La personne, elle, ne verra qu'un message générique — une raison
 * technique ne lui dirait rien.
 */
export async function identiteDiscord(
  code: string,
  cfg: ConfigOAuth,
  fetcher: Fetcher = fetch,
): Promise<ResultatIdentite> {
  try {
    const jeton = await fetcher(`${DISCORD_API}/oauth2/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: cfg.redirectUri,
        client_id: cfg.clientId,
        client_secret: cfg.clientSecret,
      }).toString(),
      signal: AbortSignal.timeout(DELAI_MS),
      cache: "no-store",
    });
    if (!jeton.ok) return { ok: false, raison: `échange du code refusé (HTTP ${jeton.status})` };

    const corps = (await jeton.json()) as { access_token?: unknown; token_type?: unknown; scope?: unknown };
    if (typeof corps.access_token !== "string" || !corps.access_token) {
      return { ok: false, raison: "réponse sans jeton" };
    }
    if (String(corps.token_type).toLowerCase() !== "bearer") {
      return { ok: false, raison: `type de jeton inattendu (${String(corps.token_type)})` };
    }
    const portees = typeof corps.scope === "string" ? corps.scope.split(" ") : [];
    if (!portees.includes("identify")) return { ok: false, raison: "portée identify non accordée" };

    const moi = await fetcher(`${DISCORD_API}/users/@me`, {
      headers: { Authorization: `Bearer ${corps.access_token}` },
      signal: AbortSignal.timeout(DELAI_MS),
      cache: "no-store",
    });
    if (!moi.ok) return { ok: false, raison: `lecture du compte refusée (HTTP ${moi.status})` };

    const compte = (await moi.json()) as { id?: unknown; username?: unknown; global_name?: unknown };
    // L'identifiant arrive en chaîne dans le JSON de Discord, et doit le rester :
    // converti en nombre, il serait arrondi au-delà de 2^53.
    if (!estIdDiscord(compte.id)) return { ok: false, raison: "identifiant de compte illisible" };

    const nom = [compte.global_name, compte.username].find((v): v is string => typeof v === "string" && v.trim() !== "");
    return { ok: true, identite: { id: compte.id, pseudo: (nom ?? compte.id).trim().slice(0, 100) } };
  } catch (e) {
    return { ok: false, raison: e instanceof Error ? `${e.name} : ${e.message}` : "erreur inconnue" };
  }
}
