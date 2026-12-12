import type { EtatRoles } from "./niveaux";

/**
 * Ce que l'admin lit quand le rôle Discord de niveau n'a pas pu être ajusté (`?roles=<état>` dans
 * l'adresse : le code voyage, la phrase est rédigée ici — jamais l'inverse). Module PUR, partagé par
 * la liste des fiches et l'écran de liaison des comptes, et couvert par `npm run test:niveaux` :
 * chaque état d'échec doit avoir sa phrase.
 *
 * « Enregistrer de nouveau » réessaie VRAIMENT : toute fiche active reliée et classée est
 * resynchronisée à chaque enregistrement (poser et retirer un rôle sont idempotents).
 */

export const ETATS_A_SIGNALER = ["permission", "absent", "configuration", "echec"] as const satisfies readonly EtatRoles[];

export const AVERTISSEMENTS_ROLES: Readonly<Record<string, string>> = {
  permission:
    "L'enregistrement est fait, mais Discord a refusé de changer un rôle de niveau : le bot a besoin de la permission « Gérer les rôles », et son rôle doit être placé AU-DESSUS des trois rôles de niveau dans la liste des rôles du serveur. Une fois corrigé, enregistrez de nouveau la fiche, ou utilisez « Resynchroniser les rôles ».",
  absent:
    "L'enregistrement est fait, mais un compte Discord relié n'est pas (ou plus) sur le serveur : son rôle de niveau n'a pas pu être ajusté.",
  configuration:
    "L'enregistrement est fait, mais les rôles de niveau n'ont pas pu être ajustés : le jeton du bot, DISCORD_GUILD_ID ou DISCORD_ROLES_NIVEAUX est incorrect ou incomplet (le détail est dans le journal du serveur, « [niveaux] »).",
  echec:
    "L'enregistrement est fait, mais Discord n'a pas répondu comme prévu : un rôle de niveau n'a pas été ajusté. Enregistrez de nouveau la fiche, ou utilisez « Resynchroniser les rôles », pour réessayer.",
};
