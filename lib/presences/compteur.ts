import { addDays, type InstantIci } from "@/lib/dates";
import type { Occurrence } from "@/lib/schedule/core";
import { commencee, type BilanSemaine } from "./core";
import { estExigee, motDuStatut, type StatutSemaine } from "./suivi";

/**
 * Le compteur d'une semaine en MOTS — module PUR, partagé par l'espace membre et le
 * bot (`npm run test:espace`, `npm run test:discord`). Écrit une seule fois : le bot
 * avait sa propre phrase, qui annonçait « Encore 2 activités à choisir » sous
 * « Toutes les activités ont commencé ».
 */

const activiteS = (n: number) => `${n} activité${n > 1 ? "s" : ""}`;

export interface EtatCompteur {
  compte: number;
  requis: number;
  atteint: boolean;
  /** Activités pas encore commencées où la personne n'est PAS annoncée : ce qu'elle peut encore choisir. */
  restantes: number;
  /** La semaine est passée (son dimanche est derrière nous). */
  passee: boolean;
  /**
   * La semaine est demandée à la personne (`estExigee`). Non exigée — avant son
   * arrivée, semaine d'arrivée, excusée, moins de 2 activités —, elle n'est jamais
   * présentée comme un manque, ni en mots, ni en couleur.
   */
  exigee: boolean;
  /** L'état en MOTS : la couleur du compteur ne le porte jamais seule. */
  phrase: string;
}

/**
 * Ce que dit le compteur de la semaine — sur le site comme dans le bot. C'est un
 * COMPTEUR, pas une relance (choix du club) : il constate, il ne presse pas. Mais il
 * ne doit pas promettre ce qui n'est plus possible — « Encore 2 activités à
 * choisir » au-dessus d'une semaine où il n'en reste qu'une, ou d'une semaine finie,
 * serait faux.
 *
 * `statut` est celui que donne `suiviDesSemaines` pour cette personne et cette
 * semaine : une semaine que l'admin n'exige pas ne se dit jamais « il en a manqué ».
 * Le `bilan` doit être compté avec le passé figé (`PasseFige`), comme celui de l'admin.
 */
export function etatCompteur(
  activites: readonly Occurrence[],
  bilan: Pick<BilanSemaine, "compte" | "requis" | "atteint" | "manquent" | "cles">,
  lundi: string,
  maintenant: InstantIci,
  statut: StatutSemaine,
): EtatCompteur {
  const passee = addDays(lundi, 6) < maintenant.date;
  const restantes = activites.filter((o) => !commencee(o, maintenant) && !bilan.cles.has(o.key)).length;
  const { compte, requis, atteint, manquent } = bilan;
  const exigee = estExigee(statut);

  // Une semaine NON exigée reste neutre même remplie : l'admin et le graphique la
  // disent « arrivée » ou « excusée », pas « obligation remplie » (constaté en revue).
  let phrase: string;
  if (!exigee && (compte > 0 || activites.length > 0)) phrase = motDuStatut(statut) ?? "Semaine non exigée";
  else if (atteint) phrase = "Obligation remplie";
  else if (activites.length === 0) {
    phrase = passee ? "Aucune activité n'était au programme" : "Aucune activité au programme pour l'instant";
  } else if (passee) phrase = `Semaine terminée : il en a manqué ${manquent}`;
  else if (restantes >= manquent) phrase = `Encore ${activiteS(manquent)} à choisir`;
  else if (restantes === 0) phrase = `Il en manque ${manquent}, et plus aucune activité n'est ouverte cette semaine`;
  else {
    const reste = restantes === 1 ? "qu'une activité" : `que ${activiteS(restantes)}`;
    phrase = `Il en manque ${manquent}, et il ne reste ${reste} à choisir cette semaine`;
  }

  return { compte, requis, atteint, restantes, passee, exigee, phrase };
}
