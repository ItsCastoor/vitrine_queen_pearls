import "server-only";
import { and, asc, eq, gte, inArray, lte, ne } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { presences } from "@/lib/db/schema";
import type { Occurrence } from "@/lib/schedule/core";
import { getWeek } from "@/lib/schedule/queries";
import { programmeDeLaSemaine, type Presence, type ProgrammeSemaine } from "./core";

/**
 * Lectures et écritures des présences. Les règles vivent dans `core.ts` : ici on
 * charge et on enregistre, rien d'autre.
 *
 * Les erreurs ne sont pas avalées : une présence qui n'a pas pu s'écrire ne doit
 * pas s'afficher comme enregistrée. Les écritures portent TOUJOURS le compte
 * Discord dans leur condition : la clé d'une activité vient d'un formulaire ou d'un
 * composant Discord, et ne désigne jamais à elle seule la présence de quelqu'un.
 */

type Ligne = typeof presences.$inferSelect;

function versPresence(r: Ligne): Presence {
  return {
    id: r.id,
    discordUserId: r.discordUserId,
    discordUsername: r.discordUsername,
    occurrenceKey: r.occurrenceKey,
    date: r.date,
  };
}

/**
 * Le programme de chaque semaine demandée (`programmeDeLaSemaine`), par lundi : ce
 * que juge `suiviDesSemaines`. Lu en STRICT, et c'est voulu : le repli tolérant de
 * l'emploi du temps rendrait une semaine vide, donc des verdicts faux (« 0, non
 * exigée ») que rien ne distinguerait de vrais. Une base injoignable se voit comme
 * telle ; l'appelant l'attrape et le dit.
 */
export async function programmesDesSemaines(lundis: Iterable<string>): Promise<Map<string, ProgrammeSemaine>> {
  const uniques = [...new Set(lundis)];
  const semaines = await Promise.all(uniques.map((l) => getWeek(l, true)));
  return new Map(uniques.map((l, i) => [l, programmeDeLaSemaine(semaines[i])]));
}

/** Toutes les présences sur la période, bornes incluses (admin, rappels). */
export async function presencesEntre(debut: string, fin: string): Promise<Presence[]> {
  const rows = await db
    .select()
    .from(presences)
    .where(and(gte(presences.date, debut), lte(presences.date, fin)))
    .orderBy(asc(presences.date), asc(presences.id));
  return rows.map(versPresence);
}

/** Les présences d'UNE personne sur la période. */
export async function presencesDe(discordUserId: string, debut: string, fin: string): Promise<Presence[]> {
  const rows = await db
    .select()
    .from(presences)
    .where(and(eq(presences.discordUserId, discordUserId), gte(presences.date, debut), lte(presences.date, fin)))
    .orderBy(asc(presences.date), asc(presences.id));
  return rows.map(versPresence);
}

/** Les présences annoncées pour UNE activité (panneau d'une séance, rappel du soir). */
export async function presencesPour(occurrenceKey: string): Promise<Presence[]> {
  const rows = await db
    .select()
    .from(presences)
    .where(eq(presences.occurrenceKey, occurrenceKey))
    .orderBy(asc(presences.id));
  return rows.map(versPresence);
}

/**
 * Annonce la personne à l'activité. Rend `true` si la présence vient d'être créée,
 * `false` si elle existait déjà — l'index unique, et non une lecture préalable,
 * garantit qu'il n'y en a jamais deux (deux clics rapprochés, deux onglets).
 */
export async function annoncer(
  qui: { discordUserId: string; discordUsername: string },
  activite: Pick<Occurrence, "key" | "date">,
): Promise<boolean> {
  const [res] = await db
    .insert(presences)
    .ignore()
    .values({
      discordUserId: qui.discordUserId,
      discordUsername: qui.discordUsername.slice(0, 100),
      occurrenceKey: activite.key,
      date: activite.date,
    });
  return res.affectedRows > 0;
}

/** Retire la présence de CETTE personne. Rend `true` si une ligne a été supprimée. */
export async function retirer(discordUserId: string, occurrenceKey: string): Promise<boolean> {
  const [res] = await db
    .delete(presences)
    .where(and(eq(presences.discordUserId, discordUserId), eq(presences.occurrenceKey, occurrenceKey)));
  return res.affectedRows > 0;
}

/**
 * Applique d'un coup les changements calculés par `changementsPresences` (menu du
 * bot) : tout ou rien, dans une transaction.
 */
export async function appliquerChangements(
  qui: { discordUserId: string; discordUsername: string },
  ajouter: readonly Pick<Occurrence, "key" | "date">[],
  retirerCles: readonly string[],
): Promise<void> {
  if (ajouter.length === 0 && retirerCles.length === 0) return;
  await db.transaction(async (tx) => {
    if (retirerCles.length > 0) {
      await tx
        .delete(presences)
        .where(and(eq(presences.discordUserId, qui.discordUserId), inArray(presences.occurrenceKey, [...retirerCles])));
    }
    if (ajouter.length > 0) {
      await tx
        .insert(presences)
        .ignore()
        .values(
          ajouter.map((a) => ({
            discordUserId: qui.discordUserId,
            discordUsername: qui.discordUsername.slice(0, 100),
            occurrenceKey: a.key,
            date: a.date,
          })),
        );
    }
  });
}

/** Les comptes qui ont déjà annoncé une présence, avec leur dernier pseudo (liaison des fiches). */
export async function comptesDesPresences(): Promise<{ discordUserId: string; pseudo: string }[]> {
  const rows = await db
    .select({ id: presences.discordUserId, pseudo: presences.discordUsername, n: presences.id })
    .from(presences)
    .orderBy(asc(presences.id));
  const parCompte = new Map<string, string>();
  for (const r of rows) parCompte.set(r.id, r.pseudo);
  return [...parCompte].map(([discordUserId, pseudo]) => ({ discordUserId, pseudo }));
}

/**
 * Range les présences d'un ÉVÉNEMENT au jour où il figure désormais (`event-<id>`),
 * après un changement de date. Les créneaux et activités ponctuelles n'en ont pas
 * besoin : la clé d'un créneau porte sa date, et une activité ponctuelle ne change
 * pas de jour. Rend le nombre de présences déplacées.
 */
export async function recalerPresencesEvenement(eventId: number, jour: string): Promise<number> {
  const [res] = await db
    .update(presences)
    .set({ date: jour })
    .where(and(eq(presences.occurrenceKey, `event-${eventId}`), ne(presences.date, jour)));
  return res.affectedRows;
}
