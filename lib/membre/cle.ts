import { createHmac } from "node:crypto";
import type { SessionOptions } from "iron-session";

/**
 * Les réglages du cookie de session d'un membre — sans `server-only`, pour être
 * testés (`npm run test:espace` scelle de vrais cookies avec). Seul le serveur
 * l'importe (`session.ts`).
 */

export const COOKIE_MEMBRE = "qp_membre";

/** Trente jours, en secondes : on se connecte surtout au téléphone, et l'accès se revérifie à chaque page. */
export const DUREE_SESSION_MEMBRE = 60 * 60 * 24 * 30;

/**
 * La clé du sceau, DÉRIVÉE de `SESSION_SECRET` et jamais égale à celle de l'admin.
 *
 * Avec la même clé, la connexion d'un membre relisait un cookie d'admin glissé
 * sous `qp_membre`, gardait ses champs et le rescellait à neuf — de quoi prolonger
 * sans fin une session d'admin (constaté en revue, reproduit). Avec deux clés,
 * chacun trouve l'autre illisible, et iron-session le traite comme une session vide.
 */
export function cleDeSessionMembre(secret: string): string {
  return createHmac("sha256", secret).update("qp_membre:session:v1").digest("hex");
}

export function optionsSessionMembre(secret: string, production: boolean): SessionOptions {
  return {
    password: cleDeSessionMembre(secret),
    cookieName: COOKIE_MEMBRE,
    // La durée se donne au SCEAU (`ttl`), pas au cookie : iron-session scelle sinon
    // pour 14 jours, et un cookie de 30 jours portait un sceau mort au 15e. Sans
    // `maxAge`, il en déduit celle du cookie (ttl − 60 s).
    ttl: DUREE_SESSION_MEMBRE,
    cookieOptions: {
      httpOnly: true,
      sameSite: "lax",
      secure: production,
      path: "/",
    },
  };
}
