import { lireDestinataires, lireRolesMentionnables, type Destinataires, type RoleMentionnable } from "./mentions";

/**
 * Ce que l'environnement du serveur dit des mentions. Séparé de `mentions.ts`, qui
 * reste pur : ici on lit `process.env`, à l'EXÉCUTION et non au build.
 */

/** Les rôles qu'on peut cocher : `DISCORD_ROLES_MENTIONNABLES`, « Nom=identifiant », séparés par des virgules. */
export function rolesMentionnables(): RoleMentionnable[] {
  return lireRolesMentionnables(process.env.DISCORD_ROLES_MENTIONNABLES);
}

/** Qui est prévenu quand un cours ne dit rien : `DISCORD_MENTION_RAPPEL`, tout le serveur s'il est vide. */
export function destinatairesParDefaut(): Destinataires | null {
  return lireDestinataires(process.env.DISCORD_MENTION_RAPPEL);
}
