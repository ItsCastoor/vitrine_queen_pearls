import "server-only";
import {
  lireRolesNiveaux,
  niveauASynchroniser,
  pireEtat,
  retirerRolesDeNiveau,
  synchroniserRoleDeNiveau,
  type EtatRoles,
  type ResultatRoles,
  type RolesNiveaux,
} from "./niveaux";
import type { NiveauId } from "../niveaux";

/**
 * Le branchement de `niveaux.ts` sur l'environnement du serveur : jeton du bot, serveur Discord et
 * `DISCORD_ROLES_NIVEAUX`. Aucun identifiant de rôle ne s'écrit dans le code ni dans le dépôt.
 *
 * NE LÈVE JAMAIS, comme ce qu'elle enveloppe. Un réglage illisible — un seul morceau suffit — est
 * journalisé et vaut « configuration » : mieux vaut ne toucher à aucun rôle que d'en poser un
 * mauvais, ou d'oublier d'en retirer un.
 */

type Lecture = { roles: RolesNiveaux } | { refus: ResultatRoles };

function reglage(): Lecture {
  const { roles, problemes } = lireRolesNiveaux(process.env.DISCORD_ROLES_NIVEAUX);
  if (problemes.length > 0) {
    console.error("[niveaux] DISCORD_ROLES_NIVEAUX illisible, aucun rôle touché :", problemes.join(" | "));
    return { refus: { etat: "configuration", details: problemes } };
  }
  return { roles };
}

function journaliser(quoi: string, r: ResultatRoles): ResultatRoles {
  if (r.etat !== "ok" && r.etat !== "ignore") {
    console.error(`[niveaux] ${quoi} (${r.etat}) :`, r.details.join(" | "));
  }
  return r;
}

const cible = () => ({ serveur: process.env.DISCORD_GUILD_ID, token: process.env.DISCORD_BOT_TOKEN });

/** Pose le rôle du niveau, retire les deux autres. */
export async function appliquerRoleDeNiveau(
  discordUserId: string | null | undefined,
  niveau: NiveauId | null,
): Promise<ResultatRoles> {
  const l = reglage();
  if ("refus" in l) return l.refus;
  return journaliser(
    "rôle de niveau non ajusté",
    await synchroniserRoleDeNiveau({ discordUserId, niveau, roles: l.roles, ...cible() }),
  );
}

/** Retire les trois rôles de niveau à un compte qui n'est plus celui de la fiche. */
export async function retirerRolesDe(discordUserId: string | null | undefined): Promise<ResultatRoles> {
  const l = reglage();
  if ("refus" in l) return l.refus;
  return journaliser("rôles de niveau non retirés", await retirerRolesDeNiveau({ discordUserId, roles: l.roles, ...cible() }));
}

export interface FicheARoler {
  niveau: string | null;
  active: boolean;
  discordUserId: string | null;
}

/**
 * Remet les rôles d'un lot de fiches d'accord avec leur niveau : « Resynchroniser les rôles » et
 * l'écran de liaison des comptes. Une fiche inactive, sans compte ou sans niveau est comptée
 * « ignorée » (rien n'est appelé). Séquentiel : trois appels par fiche, et Discord limite le débit.
 */
export async function resynchroniserFiches(lot: readonly FicheARoler[]): Promise<{
  etat: EtatRoles;
  traitees: number;
  ignorees: number;
  echecs: number;
}> {
  const etats: EtatRoles[] = [];
  let ignorees = 0;
  for (const f of lot) {
    const niveau = niveauASynchroniser(f);
    if (!niveau) {
      ignorees++;
      continue;
    }
    etats.push((await appliquerRoleDeNiveau(f.discordUserId, niveau)).etat);
  }
  const reels = etats.filter((e) => e !== "ignore");
  return {
    etat: pireEtat(etats),
    traitees: reels.length,
    ignorees: ignorees + (etats.length - reels.length),
    echecs: reels.filter((e) => e !== "ok").length,
  };
}
