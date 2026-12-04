import "server-only";
import { isNotNull } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { staff } from "@/lib/db/schema";
import { appliquerChangements, presencesDe, presencesEntre, presencesPour } from "@/lib/presences/queries";
import { contexteDuCompte } from "@/lib/presences/suivi-queries";
import { getWeek } from "@/lib/schedule/queries";
import type { Depot } from "./bot-presences";

/**
 * Le nom de la fiche de chaque compte Discord relié — fiches inactives comprises :
 * le nom désigne toujours la bonne personne, et c'est lui que l'encadrement connaît.
 *
 * LÈVE si la base ne répond pas. Ses appelants (le rappel du soir, `/presents`)
 * affichent des noms de présentes : un repli vide ne mentirait pas sur QUI vient,
 * mais il cacherait une base injoignable qui fausse déjà le reste.
 */
export async function nomsDesFiches(): Promise<Map<string, string>> {
  const rows = await db
    .select({ compte: staff.discordUserId, nom: staff.name })
    .from(staff)
    .where(isNotNull(staff.discordUserId));
  const noms = new Map<string, string>();
  for (const r of rows) {
    const nom = r.nom.trim();
    // Une fiche sans nom laisse la place au pseudo, plutôt qu'à une ligne vide.
    if (r.compte && nom) noms.set(r.compte, nom);
  }
  return noms;
}

/**
 * Les dépendances du bot, câblées sur la base. La semaine se lit en STRICT : le bot
 * décide et écrit à partir d'elle (AGENTS.md, « Un repli n'est pas une donnée »).
 * Le contexte du compte (fiche active, arrivée, semaines excusées) LÈVE de même : le
 * bot juge la semaine avec, comme l'admin. `presencesDeTous` (`presencesEntre`, une
 * requête sur la semaine) lui donne les activités qui ont eu lieu avant de quitter le
 * programme, pour que le verdict d'une semaine ne dépende pas de qui la regarde.
 */
export const depotPresences: Depot = {
  semaine: (lundi) => getWeek(lundi, true),
  presencesDe,
  presencesDeTous: presencesEntre,
  appliquerChangements,
  presencesPour,
  nomsDesFiches,
  contexteDuCompte,
};
