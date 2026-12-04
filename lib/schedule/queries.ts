import "server-only";
import { and, asc, eq, gte, lte } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { journaliserLecture } from "@/lib/data";
import { scheduleSlots, scheduleOverrides, events } from "@/lib/db/schema";
import {
  resolveWeek,
  weekDates,
  type DaySchedule,
  type OverrideInput,
  type SlotInput,
} from "./core";

/**
 * Lectures de l'emploi du temps.
 *
 * La résolution elle-même vit dans `core.ts`, sans dépendance à la base : ici
 * on ne fait que charger.
 *
 * Les colonnes `date` sont déclarées en `mode: "string"` dans le schéma, donc
 * le pilote renvoie directement des « YYYY-MM-DD ». C'est le seul format que
 * manipule la logique de récurrence, et cela évite un aller-retour par Date qui
 * décalerait d'un jour selon le fuseau du serveur.
 */

/**
 * Lecture tolérante — ou stricte, sur demande.
 *
 * Le repli existe pour la VITRINE : base injoignable ou tables pas encore
 * créées, la page doit rester affichable plutôt que de renvoyer une 500 au
 * visiteur. Un écran à moitié vide vaut mieux qu'une page d'erreur.
 *
 * Mais un repli n'est pas une donnée, et tout appelant n'a pas le droit d'en
 * tirer une conclusion. Le rappel Discord, lui, DÉCIDE à partir de ce qu'il
 * lit : une semaine illisible y devient « aucune séance », donc « rien de prévu
 * aujourd'hui », posté dans le salon et enregistré comme envoyé — un mensonge
 * que plus aucun passage ne viendra démentir. Pire encore si seules les
 * exceptions manquent : une séance annulée est annoncée comme normale.
 *
 * D'où `strict`. C'est le principe qu'appliquent aussi les présences (`lib/presences/`) :
 * appelé depuis Discord, un échec silencieux affiche une confirmation pour
 * quelque chose qui n'existe pas.
 */
async function safe<T>(run: () => Promise<T>, repli: T, strict = false): Promise<T> {
  try {
    return await run();
  } catch (err) {
    if (strict) throw err;
    journaliserLecture("emploi du temps", err);
    return repli;
  }
}

export async function getSlots(strict = false): Promise<SlotInput[]> {
  const rows = await safe(
    () =>
      db
        .select()
        .from(scheduleSlots)
        .orderBy(asc(scheduleSlots.dayOfWeek), asc(scheduleSlots.startTime)),
    [] as (typeof scheduleSlots.$inferSelect)[],
    strict,
  );

  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    description: r.description,
    dayOfWeek: r.dayOfWeek,
    startTime: r.startTime,
    endTime: r.endTime,
    category: r.category,
    intervalWeeks: r.intervalWeeks,
    anchorDate: r.anchorDate,
    startsOn: r.startsOn,
    endsOn: r.endsOn,
    isActive: r.isActive,
    mentions: r.mentions,
  }));
}

/** Exceptions d'une semaine donnée, bornes incluses. */
export async function getOverrides(monday: string, strict = false): Promise<OverrideInput[]> {
  const jours = weekDates(monday);
  const debut = jours[0];
  const fin = jours[6];

  const rows = await safe(
    () =>
      db
        .select()
        .from(scheduleOverrides)
        .where(
          and(gte(scheduleOverrides.date, debut), lte(scheduleOverrides.date, fin)),
        ),
    [] as (typeof scheduleOverrides.$inferSelect)[],
    strict,
  );

  return rows.map((r) => ({
    id: r.id,
    slotId: r.slotId,
    date: r.date,
    action: r.action,
    title: r.title,
    description: r.description,
    startTime: r.startTime,
    endTime: r.endTime,
    category: r.category,
    reason: r.reason,
    mentions: r.mentions,
  }));
}

/** Le programme complet d'une semaine, événements du site compris. */
/**
 * La semaine résolue.
 *
 * `strict` fait remonter une base injoignable au lieu de rendre une semaine
 * vide. À utiliser partout où le résultat sert à DÉCIDER plutôt qu'à afficher —
 * le rappel Discord, typiquement : « je n'ai rien lu » et « il n'y a rien » ne
 * sont pas la même chose, et seul le second peut être annoncé.
 */
export async function getWeek(monday: string, strict = false): Promise<DaySchedule[]> {
  const jours = weekDates(monday);
  const [slots, overrides, evts] = await Promise.all([
    getSlots(strict),
    getOverrides(monday, strict),
    safe(
      () =>
        db
          .select({
            id: events.id,
            slug: events.slug,
            title: events.title,
            excerpt: events.excerpt,
            startsAt: events.startsAt,
          })
          .from(events)
          .where(
            and(
              gte(events.startsAt, new Date(`${jours[0]}T00:00:00`)),
              lte(events.startsAt, new Date(`${jours[6]}T23:59:59`)),
            ),
          ),
      [] as { id: number; slug: string; title: string; excerpt: string | null; startsAt: Date | null }[],
      strict,
    ),
  ]);

  return resolveWeek(monday, slots, overrides, evts);
}

/** Un seul créneau, pour l'écran d'édition d'une occurrence. */
export async function getSlot(id: number) {
  const [row] = await db.select().from(scheduleSlots).where(eq(scheduleSlots.id, id)).limit(1);
  return row ?? null;
}
